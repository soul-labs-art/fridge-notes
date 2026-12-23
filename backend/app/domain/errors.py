class FridgeNotFoundError(Exception):
    def __init__(self, slug: str) -> None:
        super().__init__(f"fridge not found: {slug}")
        self.slug = slug
