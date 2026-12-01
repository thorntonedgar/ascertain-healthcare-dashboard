.PHONY: up up-dev down test test-backend test-frontend lint verify-formal e2e deploy-gcp

up:
	docker compose up --build

up-dev:
	docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build

down:
	docker compose down -v

test-backend:
	cd backend && uv run ruff check app tests && uv run ty check app tests && uv run mypy app tests && uv run pytest && PYTHONPATH=. uv run python evals/run_evals.py

gen-types:
	cd backend && PYTHONPATH=. uv run python scripts/export_openapi.py && cd ../frontend && npm run gen:types

test-frontend:
	cd frontend && npm run typecheck && npm run lint && npm run test:coverage && npm run build

verify-formal:
	./formal/verify.sh

test: test-backend test-frontend verify-formal

e2e:
	cd e2e && BASE_URL=http://localhost:3000 npx playwright test

deploy-gcp:
	./deploy/gcp/deploy.sh
