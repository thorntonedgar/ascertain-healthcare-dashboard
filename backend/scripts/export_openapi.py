"""Export FastAPI OpenAPI schema to backend/openapi.json for TypeScript codegen."""

import json
from pathlib import Path

from app.main import create_app


def main() -> None:
    app = create_app(enable_lifespan=False)
    schema = app.openapi()
    out_path = Path(__file__).resolve().parents[1] / "openapi.json"
    out_path.write_text(json.dumps(schema, indent=2) + "\n", encoding="utf-8")
    print(f"Exported OpenAPI schema ({len(schema.get('paths', {}))} paths) to {out_path}")


if __name__ == "__main__":
    main()
