# KIRA

KIRA is a prompt refinement and memory service for coding agents. The FastAPI backend assembles instructions from a user profile and retrieved context. The project includes a React interface and a FastMCP server.

## Example: carry project constraints into a prompt

The [refiner test](backend/tests/test_refiner.py) supplies two stored facts, `Uses Python 3.11` and `Prefers FastAPI`, plus a preference for short, direct answers. The generated system instructions contain both facts, the tone and the short density setting. This test uses fixture memories and runs without a model or database call.

```sh
cd backend
python -m pytest -q tests/test_refiner.py
```

The refiner test file also checks the empty-memory case and how a structured refinement response is parsed.

## Run locally

Create a Python virtual environment, install [backend dependencies](backend/requirements.txt), copy [the environment template](backend/.env.example) to `.env`, and configure model credentials before sending a refinement request.

```sh
cd backend
python -m pip install -r requirements.txt
python -m uvicorn main:app --port 8090 --reload
```

In a second terminal, from the repository root:

```sh
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite. For tool arguments and transport setup, see the [MCP implementation](backend/mcp_server.py) and the [setup guide](GETTING_STARTED.md). Model-backed refinement and persistent retrieval need their own integration checks. The fixture test makes no latency claim.

[MIT license](LICENSE)
