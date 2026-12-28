"""Likes become stamps (S2): small marks placed where the visitor clicked on someone's note.

`note_likes` becomes `note_stamps` with its history intact; every existing like is a `heart`
stamp (L2, "Convertirlos en un sello") at a position seeded from the id of the like, so the
same data always lands in the same place: x = 0.1 + 0.8 * frac(id * 0.6180339887498949) and
y = 0.1 + 0.8 * frac(id * 0.7548776662466927), two low-discrepancy sequences that spread the stamps
of a note over its middle without overlapping and keep them off its edges.

Downgrade turns every stamp, whatever its key and place, back into a like (they all keep who,
when and until when); the key and the position are lost.
"""

import sqlalchemy as sa
from alembic import op

revision = "0010_note_stamps"
down_revision = "0009_note_withdraw_key"
branch_labels = None
depends_on = None

INDEXES = (
    ("uq_note_likes_active", "uq_note_stamps_active"),
    ("ix_note_likes_note_created", "ix_note_stamps_note_created"),
    ("ix_note_likes_hash_created", "ix_note_stamps_hash_created"),
    ("ix_note_likes_hash_removed", "ix_note_stamps_hash_removed"),
)


def upgrade() -> None:
    op.rename_table("note_likes", "note_stamps")
    op.alter_column("note_stamps", "liker_hash", new_column_name="stamper_hash")
    for old, new in INDEXES:
        op.execute(f"ALTER INDEX {old} RENAME TO {new}")
    op.add_column(
        "note_stamps", sa.Column("stamp", sa.Text(), nullable=False, server_default="heart")
    )
    op.alter_column("note_stamps", "stamp", server_default=None)
    op.add_column("note_stamps", sa.Column("x", sa.Float(), nullable=True))
    op.add_column("note_stamps", sa.Column("y", sa.Float(), nullable=True))
    op.execute(
        "UPDATE note_stamps SET "
        "x = 0.1 + 0.8 * (id * 0.6180339887498949::double precision "
        "- floor(id * 0.6180339887498949::double precision)), "
        "y = 0.1 + 0.8 * (id * 0.7548776662466927::double precision "
        "- floor(id * 0.7548776662466927::double precision))"
    )
    op.alter_column("note_stamps", "x", nullable=False)
    op.alter_column("note_stamps", "y", nullable=False)


def downgrade() -> None:
    op.drop_column("note_stamps", "y")
    op.drop_column("note_stamps", "x")
    op.drop_column("note_stamps", "stamp")
    for old, new in INDEXES:
        op.execute(f"ALTER INDEX {new} RENAME TO {old}")
    op.alter_column("note_stamps", "stamper_hash", new_column_name="liker_hash")
    op.rename_table("note_stamps", "note_likes")
