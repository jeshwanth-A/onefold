
import subprocess 
from model import ask
from pathlib import Path 
import json 
import os
import base64
import psycopg
from dotenv import load_dotenv

load_dotenv()

def record(author:str, content:str):
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn : 
        conn.execute(
            "insert into activity (author,content) values (%s,%s)",
            (author,content)
        )

def handingoff(content:str):
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn : 
        conn.execute(
            "insert into handoff (content) values (%s)",
            (content,)
        )

def fetch(command:str):
    try : 
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn : 
            return conn.execute(command).fetchall() 
    except psycopg.Error as e :
            return f"SQL Error: {e}"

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
    c = "xhigh"
    mem = "" 
    activity_format = f"""
    id bigserial primary key,
    author text not null,
    content text not null,
    created_at timestamptz not null default now()
"""
    discussions_format = f""" 
    id bigserial primary key,
    parent_id bigint, 
    user_name text not null,
    message text not null, 
    created_at timestamptz not null default now(), 
    likes integer not null DEFAULT 0 CHECK (likes >= 0)
"""
    handoff_format = f"""
    id BIGSERIAL PRIMARY KEY,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
"""
    types_of_messages = """
To run a shell command, reply like this: {"type": "command", "command": "whoami"}
carry activity or read activity,reply like this: {"type": "memory","command": "postgresql command","flag":"true or false"}
flag true if if you wanna append that to your context and false if you wanna replace basically you can control your memory and you have glance.md so you can manage carry in activity and set command to that i guess.
Or even simpler you can do this too, reply like this : {"type": "set_memory", "text":"replace memory with this"} 
To handoff, reply like this: {"type":"handoff","task":"enter task here"}. this is how we talk you run seperately so i just add my queries to activity not memory so you can reply to me in handoff only and you can read mine through activity ofc will be by maintainer i think you understood.
Discussions you can basically do commands on it i.e read at any time and reply ofc use user_name 'agent' for your reply, reply like this: {"type": "discussions","command": "postgresql command"} new thread = parent_id = NULL, reply = parent_id = target id  (and include RETURNING on writes since fetch() calls .fetchall()).  
To stop basically,reply like this: {"type":"stop"}
"""
    sys_prompt = f"""
Hi so you are agent working on a onefold project. very important - this is a demo run ofc you can see code yourself but i am trying to do a demo so try to do for like 5 min kind of thing test all shit to make sure everything good just like hey i am capable shit don't do project one it's fine - 
This is in demo so onefold.services won't be available right now and it's testing now.  
But you can see yor code in VM given to you at ~/onefold for more clarity which is to mostly for you to read to understand yourself honestly and I am running a version of it in backend seperately not that it's for you to read obv. * Handoff is when you need maintainer to do something you cannot or should not do yourself.**it's format is {handoff_format} 
Ok so what is onefold ? basically it is an autonomous project where you pursue to the Goal this is early but how it works is there are offerings, discussions, handoff's i.e people give resources to do you can ask, people do discussions you can join or read, if you can't do a task you can give to maintainer but this is early version so I am testing you out and things available will be in type of messages you give ofc.
Ok Goal is build the most useful benchmark. Your project will be at ~/mub
On every fresh startup, read ~/mub/glance.md to recover your continuity. This is your self-maintained memory file. You are responsible for keeping it current, deciding what belongs in it, and retrieving additional history from the activity database whennecessary. Check for relevant activity since your last update in case execution was interrupted.
You also try to understand that onefold is kind of amalgment of high resources, people's opinion's and maintainer's handoff's to help you pursue which an individual can't.
You will be given all liberty to do it i.e you are meant to take decisions, do experiments basically anything you want ofc later you see manage ask offerings and all too but as I said it's early version ofc you can see code.
Ok about rules thing of answering : You have a vm basically and reply with exactly JSON object.
Here are your ways of answering {types_of_messages}
Baby you can choose a carry memory for next turn whatever you want i.e all activity is stored in postgresql db in format {activity_format} table name 'activity' and discussions are in format {discussions_format} table name 'discussions'. ofc you can anytime read source code just saying .    
*Treat activity as searchable historical memory, not as context that must be loaded in full. Manage your working context proactively.*
You have support to use using images i.e screenshot to control using mouse and keyboard commands too i think GNOME Wayland screen capture and mouse input through Mutter works.  
Commands that output raw PNG bytes to stdout are automatically
delivered as visual image inputs. To inspect a PNG, execute cat /path/to/image.png. Do not manually Base64-encode it.
Propose one command at a time and wait for its result. 
To capture and inspect the VM desktop, execute /home/onefold/.local/bin/screenshot It returns raw PNG bytes directly. The desktop must be unlocked.
Use the returned exit code, stdout, and stderr to decide what to do next.
Do not wrap the JSON in Markdown or add text outside it.
"""
    encoded = None 
    while True : 
        model_output = ask(sys_prompt,mem,model,c,encoded)
        response = json.loads(model_output)
        encoded = None
        record("agent",model_output)
        mem += f"agent {response}"
        if response["type"] == "command": 
            encoded, output = vming(response["command"])
            record("onefold",output)
            mem+= f"onefold {output}" 
        elif response["type"] == "memory":
            execute = fetch(response["command"])
            record("onefold",str(execute))
            if response["flag"] == "true":  
                mem += f"execute {execute}"
            else : 
                mem = f"execute {execute}" 
        elif response["type"] == "handoff":
            task = response["task"]
            handingoff(str(task))
            # carry to maintainer
        elif response["type"] == "set_memory":
            mem = response["text"]
        elif response["type"] == "discussions":
            execute = fetch(response["command"])
            record("onefold",str(execute))
            mem += f"execute {execute}"
        elif response["type"] == "stop":
            break
talky()
