
import subprocess 
from pathlib import Path 
import json 
import base64
import os 
import psycopg
from dotenv import load_dotenv

load_dotenv()

def sync_onefold():
    repo = "https://github.com/jeshwanth-A/onefold.git"
    key = Path.home() / ".ssh" / "testonefold_ed25519"
    username = "onefold"
    port = "2222"
    address = "127.0.0.1"
    command = """
    cd ~/onefold &&
    test -d .git &&
    git fetch -q origin main &&
    git reset --hard -q FETCH_HEAD &&
    git clean -fdqx &&
    git rev-parse --short HEAD
"""
    response = subprocess.run([
        "ssh","-i",str(key),"-p",port, f"{username}@{address}", command], 
        capture_output = True, text = True,check = True)
    commit = response.stdout.strip()
    record("maintainer",f"Git {commit} synced to VM")
    print(f"\ngit done")

def setup_git():
    repo = "https://github.com/jeshwanth-A/onefold.git"
    key = Path.home() / ".ssh" / "testonefold_ed25519"
    username = "onefold"
    port = "2222"
    address = "127.0.0.1"
    command = f"""
    set -e
    mkdir -p ~/onefold
    cd ~/onefold

    if ! command -v git >/dev/null 2>&1; then
        sudo apt update
        sudo apt install -y git
    fi

    if [ ! -d .git ]; then
        git clone {repo} .
    fi

    test "$(git remote get-url origin)" = "{repo}"
    """    
    subprocess.run([
        "ssh","-t","-i",str(key),"-p",port, f"{username}@{address}", command],check=True)
    record("maintainer",f"onefold is available")
    print(f"\nonefold generated")

def record(author:str, content:str):
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn : 
        conn.execute(
            "insert into activity (author,content) values (%s,%s)",
            (author,content)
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

if __name__ == "__main__": 
    a = int(input("\npress 2 for now -- 0-toggles\n0.1-toggle agent\n0.2-toggle website\n0.3-toggle db\n\n1-database\n1.1-reset discussions\n1.2-reset activity\n1.3-view discussions\n1.4-view activity\n2-VM\n2.1-sync git with onefold\n2.2-setup git in VM"))
    if a == 2 : 
        sync_onefold()
    elif a == 0.1 : 
        print("wait")
        #talky()
    elif a == 2.2 : 
        setup_git()
    elif a == 0 : 
        handoffs = fetch("select * from handoff")
        print(handoffs)
        while True : 
            query = input ("maintainer: ")
            record("maintainer",query)
