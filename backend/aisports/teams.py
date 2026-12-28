"""Создание команды и ключ её ссылок на чек-ин."""
from __future__ import annotations

import os
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from .crypto import Vault, b64u
from .models import Team
from .teamdata import seal_link_key


def create_team(db: Session, vault: Vault, name: str, sport: str = "") -> Team:
    public_id = os.urandom(9).hex()  # номер указывают в командах: дефис в начале приняли бы за параметр
    team = Team(public_id=public_id, name=name, sport=sport, link_id=b64u(os.urandom(6)),
                link_key=seal_link_key(vault, public_id, b64u(os.urandom(32))), rev=1)
    db.add(team)
    db.flush()
    return team


def rotate_link_key(vault: Vault, team: Team) -> None:
    """Новый ключ отзывает все выданные ссылки на чек-ин."""
    team.link_id = b64u(os.urandom(6))
    team.link_key = seal_link_key(vault, team.public_id, b64u(os.urandom(32)))
    team.link_key_at = datetime.now(UTC)
