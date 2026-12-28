# cliproxy of sol
import sys
import requests

BASE_URL = "http://127.0.0.1:8317/v1"
MODEL = "gpt-6.3-astra"  # Not in live :8317 /v1/models (live GPTs: gpt-6-luna, gpt-6-chat-thinking, gpt-5.6-luna, gpt-5.6-terra)
EFFORT = "medium"


def extract_text(data: dict) -> str:
    """Pull final text out of an OpenAI /v1/responses JSON payload."""
    if data.get("output_text"):
        return data["output_text"]

    parts = []
    for item in data.get("output", []):
        if item.get("type") != "message":
            continue
        for block in item.get("content", []):
            if block.get("type") in ("output_text", "text") and block.get("text"):
                parts.append(block["text"])
    return "\n".join(parts)


def ask(sys_prompt : str, prompt: str, model: str = MODEL, effort: str = EFFORT, encoded = None) -> str:
    """Send a prompt to CLIProxy's Responses endpoint and return the reply text."""
    payload = {
        "model": model,
        "input": [
            {
                "role": "system",
                "content": [{"type": "input_text", "text": sys_prompt}],
            },
            {
                "role": "user",
                "content": [{"type": "input_text", "text": prompt}],
            }
        ],
        "reasoning": {"effort": effort},
    }    
    if encoded is not None:
        payload["input"][1]["content"].append({
            "type": "input_image",
            "image_url": f"data:image/png;base64,{encoded}",
        })
    headers = {
        "Authorization": "Bearer dummy",
        "Content-Type": "application/json",
    }
    resp = requests.post(
        f"{BASE_URL}/responses",
        json=payload,
        headers=headers,
        timeout=180,
    )
    if not resp.ok:
        raise RuntimeError(f"CLIProxy HTTP {resp.status_code}: {resp.text}")
    return extract_text(resp.json())


if __name__ == "__main__":
    prompt = " ".join(sys.argv[1:]).strip() or "Say hi in one line."
    try:
        print(ask(prompt))
    except requests.ConnectionError:
        sys.exit("CLIProxy is not running on 127.0.0.1:8317 (start cli-proxy-api in server-hub).")
    except RuntimeError as err:
        sys.exit(str(err))
