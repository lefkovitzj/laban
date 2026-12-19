from base64 import b64decode
from io import BytesIO
from uuid import uuid4

from PIL import Image, ImageOps
from sqlalchemy import delete
from sqlalchemy.orm import Session

from database import sessions
from models.projects import BackgroundImage, ProjectAppearance, ProjectRecord

from .projects import ProjectError, lock_project_for_owner, require_project_access


class InvalidBackground(ProjectError):
    pass


class BackgroundNotFound(ProjectError):
    pass


def normalize_image(encoded: str) -> bytes:
    try:
        raw = b64decode(encoded, validate=True)
        if len(raw) > 5 * 1024 * 1024:
            raise InvalidBackground
        with Image.open(BytesIO(raw), formats=("JPEG", "PNG", "WEBP")) as image:
            if image.width * image.height > 16_000_000 or getattr(
                image, "is_animated", False
            ):
                raise InvalidBackground
            image.thumbnail((2560, 2560))
            pixels = ImageOps.exif_transpose(image).convert("RGBA")
            # Flatten transparency and discard metadata, including any location data.
            result = Image.new("RGB", pixels.size, "#222a20")
            result.paste(pixels, mask=pixels.getchannel("A"))
            output = BytesIO()
            result.save(output, "JPEG", quality=85)
            return output.getvalue()
    except (
        OSError,
        ValueError,
        SyntaxError,
        EOFError,
        Image.DecompressionBombError,
    ) as error:
        raise InvalidBackground from error


def replace_background(
    session: Session,
    project_id: int,
    current: str | None,
    requested: str | None,
    upload: str | None,
) -> str | None:
    # Keys can only retain the current image. Never attach a key from another scope.
    if requested is not None and requested != current:
        raise InvalidBackground
    if upload is None and current == requested:
        return current
    if current:
        session.execute(
            delete(BackgroundImage).where(
                BackgroundImage.project_id == project_id, BackgroundImage.key == current
            )
        )
    if upload is None:
        return None
    key = uuid4().hex
    session.add(
        BackgroundImage(project_id=project_id, key=key, content=normalize_image(upload))
    )
    return key


def read_background(project_id: int, account_id: int, key: str) -> bytes:
    with sessions() as session:
        require_project_access(session, project_id, account_id)
        image = session.get(BackgroundImage, (project_id, key))
        if image is None:
            raise BackgroundNotFound
        return image.content


def update_appearance(
    project_id: int,
    account_id: int,
    theme: str,
    background_image_key: str | None,
    background_upload: str | None,
) -> ProjectRecord:

    with sessions.begin() as session:
        project = lock_project_for_owner(session, project_id, account_id)
        if project.appearance is None:
            project.appearance = ProjectAppearance()
        project.appearance.theme = theme
        project.appearance.background_image_key = replace_background(
            session,
            project_id,
            project.appearance.background_image_key,
            background_image_key,
            background_upload,
        )
    return project
