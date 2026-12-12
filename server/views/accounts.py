from email_validator import EmailNotValidError, validate_email
from pydantic import BaseModel, ConfigDict, Field, field_validator


def normalize_email(value: str) -> str:
    try:
        return validate_email(value.strip(), check_deliverability=False).normalized.casefold()
    except EmailNotValidError:
        raise ValueError("Enter a valid email address.") from None


class Profile(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: str = Field(max_length=254)
    display_name: str = Field(min_length=1, max_length=100)

    @field_validator("email")
    @classmethod
    def validate_address(cls, value: str) -> str:
        return normalize_email(value)


class Registration(Profile):
    password: str = Field(min_length=6, max_length=128, strict=True)

    # Preserve whitespace in passwords while trimming profile fields.
    model_config = ConfigDict(str_strip_whitespace=False)

    @field_validator("display_name", mode="before")
    @classmethod
    def trim_display_name(cls, value):
        return value.strip() if isinstance(value, str) else value


class Account(Profile):
    model_config = ConfigDict(from_attributes=True)

    id: int
