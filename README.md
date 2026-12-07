# CodeGen AI (Python / Flask)
Flask backend + MongoDB + vanilla JS frontend + Anthropic API.

## Run locally
1. Install Python 3.9+ and MongoDB (or use a free MongoDB Atlas URI).
2. Create a virtual environment:
   - macOS/Linux: `python3 -m venv venv && source venv/bin/activate`
   - Windows: `python -m venv venv && venv\Scripts\activate`
3. `pip install -r requirements.txt`
4. Copy `.env.example` to `.env` and fill in ANTHROPIC_API_KEY, MONGODB_URI, JWT_SECRET.
5. `python app.py` then open http://localhost:3000

API keys live only in `.env` on the server; the browser never sees them.
Flow: Sign up -> Generate Code -> results saved to History -> manage them in Dashboard.
