"""Add the rounded, speech bubble and scalloped paper silhouettes."""

from alembic import op

revision = "0008_paper_shapes"
down_revision = "0007_note_texts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for shape in ("rounded", "bubble", "badge"):
        op.execute(f"ALTER TYPE paper_shape ADD VALUE IF NOT EXISTS '{shape}'")


def downgrade() -> None:
    # The cast fails atomically if a note still uses one of the new silhouettes.
    op.execute("ALTER TYPE paper_shape RENAME TO paper_shape_expanded")
    op.execute(
        "CREATE TYPE paper_shape AS ENUM ('square', 'heart', 'flower', 'star', 'cloud', 'circle')"
    )
    op.execute(
        "ALTER TABLE notes ALTER COLUMN paper_shape TYPE paper_shape "
        "USING paper_shape::text::paper_shape"
    )
    op.execute("DROP TYPE paper_shape_expanded")
