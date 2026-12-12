from sqlalchemy import create_engine, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker

from models import Base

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


def initialize_schema() -> None:
    with engine.begin() as connection:
        # Serialize schema creation when multiple app processes start together.
        connection.execute(select(func.pg_advisory_xact_lock(493471930)))
        Base.metadata.create_all(connection)


if __name__ == "__main__":
    initialize_schema()
