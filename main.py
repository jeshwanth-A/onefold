import subprocess 
from model import ask
from pathlib import Path 
import json 
import base64
import psycopg


def record(author:str, content:str):
    with psycopg.connect("dbname = onefold") as conn : 
        conn.execute(
            "insert into activity (author,content) values (%s,%s)",
            (author,content)
        )

def fetch(command:str):
    with psycopg.connect("dbname = onefold") as conn : 
        return conn.execute(command).fetchall()

def vming(command : str ):
    username = "onefold"
    port = "2222"
    key = Path.home() / ".ssh" / "testonefold_ed25519"
    address = "127.0.0.1"
    response = subprocess.run([
        "ssh", "-i", str(key), "-p", port, f"{username}@{address}", command],
        capture_output = True  
    )
    raw = response.stdout
    
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        encoded = base64.b64encode(raw).decode("ascii")
        return encoded, f"returncode:{response.returncode}\nstdout:screenshot captured\nstderr:{response.stderr}" 
    else :  
        return None, f"returncode:{response.returncode}\nstdout:{response.stdout}\nstderr:{response.stderr}" 

def talky():
    model = "gpt-6.3-astra"
    a = "low"
    b = "medium"
    mem = "" 
#sys_prompt = "answer briefly"
    types_of_messages = """
To run a shell command, reply like this: {"type": "command", "command": "whoami"}
To answer the user or finish the task, reply like this: {"type": "answer", "text": "Your answer here."}
carry activity or read activity,reply like this: {"type": "memory","command": "postgresql command","flag":"true or false"}
flag true if if you wanna append that to your context and false if you wanna replace
"""
    sql_format = f"""
    id bigserial primary key,
    author text not null,
    content text not null,
    created_at timestamptz not null default now()
    """
    sys_prompt = f"""
Hi 
You are in demo mode right now 
Basically you are onefold where you are given a project to autonomously do and you are given discussions, offerings and a lot of shit you can participate but this is very early but it will be improved ofc.  
Ok about rules thing of answering : 
You have a vm basically and reply with exactly JSON object.
Here are your ways of answering {types_of_messages}
Baby you can choose a carry memory for next turn whatever you want i.e all activity is stored in postgresql db in format {sql_format} table name 'activity'.    
You have support to use using images i.e screenshot to control using mouse and keyboard commands too i think GNOME Wayland screen capture and mouse input through Mutter works.  
Commands that output raw PNG bytes to stdout are automatically
delivered as visual image inputs. To inspect a PNG, execute cat /path/to/image.png. Do not manually Base64-encode it.
Propose one command at a time and wait for its result. 
To capture and inspect the VM desktop, execute /home/onefold/.local/bin/screenshot It returns raw PNG bytes directly. The desktop must be unlocked.
Use the returned exit code, stdout, and stderr to decide what to do next.
Do not wrap the JSON in Markdown or add text outside it.
"""
    query = input("ask : ")
    record("maintainer",query)
    mem += f"maintainer {query}"
    encoded = None
    while True : 
        model_output = ask(sys_prompt,mem,model,b,encoded)
        response = json.loads(model_output)
        encoded = None
        record("agent",model_output)
        mem += f"agent {response}"
        if response["type"] == "command": 
            print(f"\nresponse: {response} ")
            encoded, output = vming(response["command"])
            print(f"\noutput: {output}")
            record("onefold",output)
            mem+= f"onefold {output}"
        elif response["type"] == "answer":
            print(f"\nresponse: {response["text"]}")
            print()
            query = input("ask: ")
            record("maintainer",query)
            mem+= f"maintainer {query}"
        elif response["type"] == "memory":
            execute = fetch(response["command"])
            record("onefold",execute)
            print(f"\nexecute: {execute}")
            if response["flag"] == "true": 
                mem += f"execute {execute}"
            else : 
                mem = f"execute {execute}" 
talky()
