import re
from collections import defaultdict

from sqlalchemy import BigInteger, create_engine, func, inspect, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Mapped, Session, mapped_column, registry, sessionmaker

from models import Base, BoardColumnRecord, BoardRecord, CardRecord
from models.cards import CardLink, ProjectTag

engine = create_engine(
    "postgresql+psycopg://",
    connect_args={"connect_timeout": 3},
    pool_pre_ping=True,
)
sessions = sessionmaker(engine, expire_on_commit=False)


def database_is_ready() -> bool:
    try:
        with engine.connect() as connection:
            connection.execute(select(1))
    except SQLAlchemyError:
        return False
    return True


# Separate metadata keeps this development-only table out of fresh installations.
@registry().mapped
class LegacyCardDetails:
    __tablename__ = "card_details"

    card_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tags: Mapped[list[dict | str]] = mapped_column(JSONB)
    attachment: Mapped[str | None]


def _migrate_card_details(session: Session) -> None:
    query = (
        select(CardRecord, BoardRecord.project_id, LegacyCardDetails)
        .join(BoardColumnRecord, BoardColumnRecord.id == CardRecord.column_id)
        .join(BoardRecord, BoardRecord.id == BoardColumnRecord.board_id)
        .join(LegacyCardDetails, LegacyCardDetails.card_id == CardRecord.id)
        .where(
            (LegacyCardDetails.tags != []) | LegacyCardDetails.attachment.is_not(None)
        )
        .order_by(CardRecord.id)
    )
    rows = session.execute(query).all()
    if not rows:
        return
    known = {
        (tag.project_id, tag.title_key): tag for tag in session.scalars(select(ProjectTag))
    }
    for card, project_id, details in rows:
        link = details.attachment
        if link and link not in card.description.split():
            card.description = (
                f"{card.description}\n\n{link}" if card.description else link
            )
            card.version += 1
        details.attachment = None
        for value in details.tags:
            title = value if isinstance(value, str) else value["title"]
            key = title.casefold()
            if (project_id, key) not in known:
                color = "#daf38a" if isinstance(value, str) else value["color"]
                known[project_id, key] = ProjectTag(
                    project_id=project_id, title=title, title_key=key, color=color
                )
            tag = known[project_id, key]
            if tag not in card.tags:
                card.tags.append(tag)
        details.tags = []


def _migrate_related_cards(session: Session) -> None:
    # Preserve navigation from both ends of existing relationships.
    references = defaultdict(set)
    for link in session.scalars(select(CardLink).where(CardLink.blocker.is_(False))):
        references[link.card_id].add(link.target_id)
        references[link.target_id].add(link.card_id)
        session.delete(link)
    if not references:
        return
    for card in session.scalars(
        select(CardRecord).where(CardRecord.id.in_(references.keys()))
    ):
        plain_text = re.sub(
            r"""\bhttps?://[^\s<>"']+""", " ", card.description, flags=re.IGNORECASE
        )
        existing = set(re.findall(r"(?<![\w/#])#([1-9][0-9]*)\b", plain_text))
        missing = [
            f"#{target}"
            for target in sorted(references[card.id])
            if str(target) not in existing
        ]
        if missing:
            card.description = "\n\n".join(
                filter(None, (card.description, " ".join(missing)))
            )
            card.version += 1


def _migrate_project_tags(connection) -> None:
    # Rename in place so the existing card_tags foreign key follows the catalog.
    connection.exec_driver_sql("ALTER TABLE board_tags RENAME TO project_tags")
    connection.exec_driver_sql("""
        ALTER TABLE project_tags ADD COLUMN project_id bigint REFERENCES projects(id) ON DELETE CASCADE
    """)
    connection.exec_driver_sql("""
        UPDATE project_tags SET project_id = boards.project_id
        FROM boards WHERE boards.id = project_tags.board_id
    """)
    # Reattach cards before removing duplicates. The oldest tag supplies the title and color.
    connection.exec_driver_sql("""
        INSERT INTO card_tags (card_id, tag_id)
        SELECT links.card_id, tags.canonical
        FROM card_tags links JOIN (
            SELECT id, min(id) OVER (PARTITION BY project_id, title_key) AS canonical
            FROM project_tags
        ) tags ON tags.id = links.tag_id
        WHERE tags.id <> tags.canonical
        ON CONFLICT DO NOTHING
    """)
    connection.exec_driver_sql("""
        DELETE FROM project_tags
        WHERE id NOT IN (SELECT min(id) FROM project_tags GROUP BY project_id, title_key)
    """)
    connection.exec_driver_sql("""
        ALTER TABLE project_tags DROP COLUMN board_id, ALTER COLUMN project_id SET NOT NULL,
            ADD UNIQUE (project_id, title_key)
    """)


def initialize_schema() -> None:
    with engine.begin() as connection:
        # Serialize schema creation when multiple app processes start together.
        connection.execute(select(func.pg_advisory_xact_lock(493471930)))
        schema = inspect(connection)
        if schema.has_table("cards") and not any(
            column["name"] == "backlog_project_id" for column in schema.get_columns("cards")
        ):
            connection.exec_driver_sql("""
                ALTER TABLE cards
                    ALTER COLUMN column_id DROP NOT NULL,
                    ADD COLUMN backlog_project_id bigint REFERENCES projects(id) ON DELETE CASCADE,
                    ADD COLUMN ready boolean NOT NULL DEFAULT false,
                    ADD CONSTRAINT ck_card_location CHECK ((column_id IS NULL) <> (backlog_project_id IS NULL)),
                    ADD CONSTRAINT ck_backlog_ready CHECK (NOT ready OR backlog_project_id IS NOT NULL),
                    ADD UNIQUE (backlog_project_id, position) DEFERRABLE INITIALLY DEFERRED
            """)
        if schema.has_table("board_tags"):
            _migrate_project_tags(connection)
        Base.metadata.create_all(connection)
        with Session(bind=connection) as session, session.begin():
            if inspect(connection).has_table("card_details"):
                _migrate_card_details(session)
            _migrate_related_cards(session)


if __name__ == "__main__":
    initialize_schema()
