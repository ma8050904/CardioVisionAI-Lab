import os

from dotenv import load_dotenv
from google import genai

load_dotenv()
client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY"))

print("Fetching models...")
models = client.models.list()
for m in models:
    print(m.name, "-", getattr(m, "supported_generation_methods", []))
