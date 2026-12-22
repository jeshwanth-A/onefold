
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv 
import psycopg 
from psycopg.rows import dict_row
import os
import json
from pydantic import BaseModel
from urllib.request import Request,urlopen
from urllib.error import HTTPError
    
load_dotenv(Path(__file__).resolve().parent.parent / ".env", interpolate=False)
STATIC = Path(__file__).resolve().parent / "static"
app = FastAPI()
app.mount("/static", StaticFiles(directory=STATIC), name="static")

listcache = {}

@app.get("/files")
def list_files():
    last_etag = None
    if listcache : 
        last_etag = listcache["last_etag"] 
    headers = {
        "Authorization" : f"Bearer {os.environ["GITHUB_TOKEN"]}"
    }
    if last_etag is not None : 
        headers["If-None-Match"] = last_etag
    GITHUB_TREE_URL = "https://api.github.com/repos/onefoldprojects/mub/git/trees/main?recursive=1"
    try : 
        with urlopen(Request(GITHUB_TREE_URL,headers=headers), timeout = 10) as res : 
            data = json.loads(res.read())
            etag = res.headers.get("ETag")
            listcache["last_etag"] = etag
            listcache ["data"] = data
        return {"files": [{"path":items["path"],"size":items["size"]} for items in data["tree"] if items["type"] == "blob"]}
    except HTTPError as e:
        if e.code == 304:
            data = listcache["data"]
            return {"files": [{"path":items["path"],"size":items["size"]} for items in data["tree"] if items["type"] == "blob"]}
        raise

cache = {} 
@app.get("/file")
def get_file(file_path:str):
    last_etag = None
    if file_path in cache : 
        last_etag = cache[file_path][0]
    real_path = f"https://api.github.com/repos/onefoldprojects/mub/contents/{file_path}?ref=main"
    headers = {
        "Authorization" : f"Bearer {os.environ["GITHUB_TOKEN"]}",
        "Accept": "application/vnd.github.raw+json",
    }
    if last_etag is not None:
        headers["If-None-Match"] = last_etag
    try : 
        with urlopen(Request(real_path,headers=headers), timeout = 10) as res : 
            data =res.read()
            text = data.decode("utf-8")
            etag = res.headers.get("ETag")
            cache[file_path] = [etag,text,len(data)]
            return {"content":text,"size":len(data)}
    except HTTPError as e:
        if e.code == 304:
            return {"content":cache[file_path][1],"size":cache[file_path][2]}
        raise

@app.get("/")
@app.get("/mub")
def home():
    return FileResponse(STATIC / "index.html")

class NewPost(BaseModel):  
    user_name : str
    message : str
    parent_id : int | None = None 

class inboxPost(BaseModel):
    from_user : str 
    to_user : str 
    message : str 

class offerPost(BaseModel): 
    user_name : str
    request : str
    message : str 

@app.get("/activity")
def get_activity(author:str | None = None, limit :int = 50):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        if author is None: 
            return conn.execute("""
                select * from activity order by id desc limit %s
            """,(limit,)
            ).fetchall()
        else : 
            return conn.execute(""" 
                select * from activity where author = %s order by id desc limit %s
            """,(author,limit)
            ).fetchall()

@app.post("/discuss")
# could be post or reply
def post_discussion(post:NewPost):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
            return conn.execute("""
                insert into discussions (parent_id,user_name,message) values (%s,%s,%s) returning *
                """,(post.parent_id,post.user_name,post.message)
            ).fetchone() 

@app.post("/discussions/like")
def like_discussion(target_id:int):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
            return conn.execute("""
                update discussions set likes = likes + 1 where id = %s returning likes
                """,(target_id,)
            ).fetchone() 

@app.get("/discussions")
def get_discussion():
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute("""
            select * from discussions order by id desc 
        """
        ).fetchall()

@app.get("/handoffs")
def get_handoffs(limit :int = 50):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn :  
        return conn.execute(""" 
            select * from handoff order by id desc limit %s
        """,(limit,)
        ).fetchall()

@app.get("/convo")
def get_convo(limit :int = 50):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn :  
        return conn.execute(""" 
            select * from maintainer order by id desc limit %s
        """,(limit,)
        ).fetchall()

@app.get("/contributions")
def get_contributions(limit :int = 50):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn :  
        return conn.execute(""" 
            select * from contributions order by id desc 
        """
        ).fetchall()

@app.get("/offerings")
def get_offerings():
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn :  
        return conn.execute(""" 
            select * from offerings order by id 
        """
        ).fetchall()

@app.post("/offers")
def post_offers(post:offerPost):
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn : 
        conn.execute("""
            insert into offers (user_name,request,message) values (%s,%s,%s)
        """,(post.user_name,post.request,post.message)
        )

@app.post("/postinbox")
def get_inbox(post:inboxPost):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute("""
            insert into inbox (from_user,to_user,message) values (%s,%s,%s) returning *
            """,(post.from_user,post.to_user,post.message)
        ).fetchone() 

@app.get("/getinbox")
def getinbox(user : str):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute("""
            select * from inbox where from_user = %s or to_user = %s order by id desc
        """,(user,user)
        ).fetchall()

