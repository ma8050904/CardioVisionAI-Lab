
file_path = "main.py"
with open(file_path, "r", encoding="utf-8") as f:
    content = f.read()

# Replace Gemini -> LLM
content = content.replace("Gemini", "LLM")
# Replace gemini -> llm
content = content.replace("gemini", "llm")
# Replace GEMINI -> LLM
content = content.replace("GEMINI", "LLM")

with open(file_path, "w", encoding="utf-8") as f:
    f.write(content)
print("Replaced successfully!")
