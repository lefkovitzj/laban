import re
from collections import defaultdict

from sqlalchemy import BigInteger, create_engine, func, inspect, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Mapped, Session, mapped_column, registry, sessionmaker

from models import Base, BoardColumnRecord, CardRecord
from models.cards import BoardTag, CardLink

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
        select(CardRecord, BoardColumnRecord.board_id, LegacyCardDetails)
        .join(BoardColumnRecord, BoardColumnRecord.id == CardRecord.column_id)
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
        (tag.board_id, tag.title_key): tag for tag in session.scalars(select(BoardTag))
    }
    for card, board_id, details in rows:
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
            if (board_id, key) not in known:
                color = "#daf38a" if isinstance(value, str) else value["color"]
                known[board_id, key] = BoardTag(
                    board_id=board_id, title=title, title_key=key, color=color
                )
            tag = known[board_id, key]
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


def initialize_schema() -> None:
    with engine.begin() as connection:
        # Serialize schema creation when multiple app processes start together.
        connection.execute(select(func.pg_advisory_xact_lock(493471930)))
        Base.metadata.create_all(connection)
        with Session(bind=connection) as session, session.begin():
            if inspect(connection).has_table("card_details"):
                _migrate_card_details(session)
            _migrate_related_cards(session)


if __name__ == "__main__":
    initialize_schema()
