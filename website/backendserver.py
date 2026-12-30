
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv 
import psycopg 
from psycopg.rows import dict_row
import os
import json
import time
from pydantic import BaseModel
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from fastapi import Cookie, Depends, HTTPException
from hashlib import sha256
from fastapi import Response
from secrets import token_urlsafe
from fastapi import Header
from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token
from psycopg_pool import ConnectionPool
from contextlib import asynccontextmanager
import threading

class GoogleLogin(BaseModel):
    credential: str
    
load_dotenv()
STATIC = Path(__file__).resolve().parent / "static"

pool = ConnectionPool(
    os.environ["DATABASE_URL"],
    min_size = 1,
    max_size = 5,
    timeout = 10,
    open = False,
    kwargs = {"row_factory" : dict_row},
    check = ConnectionPool.check_connection,
)

@asynccontextmanager
async def lifespan(app: FastAPI):
    pool.open()
    yield
    pool.close()

app = FastAPI(lifespan=lifespan)
app.mount("/static", StaticFiles(directory=STATIC), name="static")

_cache = {}
cache_tl = 4
_cache_lock = threading.Lock()

def cacheit(key:str,function):
    hit = _cache.get(key)
    if hit and time.monotonic() < hit[0]:
        return hit[1]
    with _cache_lock: 
        hit = _cache.get(key)
        if hit and time.monotonic() < hit[0]:
            return hit[1]
        response = function()
        _cache[key] = (time.monotonic() + cache_tl, response)
        return response

def load_user(session: str | None = Cookie(default=None)):
    if not session:
        raise HTTPException(401, "Please sign in")
    token_hash = sha256(session.encode()).hexdigest()
    with pool.connection() as conn: 
        user = conn.execute("""
            select u.id,u.user_name,u.google_sub,u.email,u.role,u.created_at from sessions s left join users u on u.id = s.user_id 
            where s.token_hash = %s and s.expires_at > NOW()
        """,(token_hash,)
        ).fetchone()
    if user is None : 
        raise HTTPException(401, "Please sign in")
    return user 

@app.get("/")
@app.get("/mub")
def home():
    return FileResponse(STATIC / "index.html")

listcache = {}

@app.get("/me")
def me(user: dict = Depends(load_user)):
    return {
        "id": user["id"],
        "user_name": user["user_name"],
        "role": user["role"]
    }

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

class NewPost(BaseModel):  
    message : str
    parent_id : int | None = None 

class inboxPost(BaseModel):
    to_user : int | None = None 
    receiver_name : str | None = None 
    message : str 

class offerPost(BaseModel): 
    request : str
    message : str 

@app.get("/worksnaps")
def get_worksnaps(limit :int = 50):
    def fetch():
        with pool.connection() as conn:
            return conn.execute("""
                select id, heading, summary, created_at from worksnaps where approval = 'passed' order by id desc limit %s
            """,(limit,)
            ).fetchall()
    if limit != 51 : 
        return fetch()
    return cacheit("worksnaps",fetch)

def clearcache(key:str,function):
    result = function()
    with _cache_lock: 
        _cache.pop(key, None)
    return result

@app.post("/discuss")
# could be post or reply
def post_discussion(post:NewPost,user: dict = Depends(load_user)):
    def fetch():
        with pool.connection() as conn: 
            return conn.execute("""
                insert into discussions (parent_id,user_id,user_name,message) values (%s,%s,%s,%s) returning *
                """,(post.parent_id,user["id"],user["user_name"],post.message)
            ).fetchone()
    return clearcache("discussions",fetch)

@app.post("/discussions/like")
def like_discussion(target_id:int,user: dict = Depends(load_user)):
    def fetch():
        with pool.connection() as conn: 
            return conn.execute("""
                update discussions set likes = likes + 1 where id = %s returning likes
                """,(target_id,)
            ).fetchone() 
    return clearcache("discussions",fetch)

@app.get("/discussions")
def get_discussion():
    def fetch():
        with pool.connection() as conn: 
            return conn.execute("""
                select * from discussions where user_name != 'agent' or approval='passed' order by id desc 
            """
            ).fetchall()
    return cacheit("discussions",fetch) 

@app.get("/contributions")
def get_contributions():
    def fetch():
        with pool.connection() as conn:  
            return conn.execute(""" 
                select * from contributions order by id desc 
            """
            ).fetchall()
    return cacheit("contributions",fetch)

@app.get("/offerings")
def get_offerings():
    def fetch():
        with pool.connection() as conn:  
            return conn.execute(""" 
                select * from offerings where approval = 'passed' order by id 
            """
            ).fetchall()
    return cacheit("offerings",fetch)

@app.post("/offers")
def post_offers(post:offerPost,user: dict = Depends(load_user)):
    with pool.connection() as conn: 
        conn.execute("""
            insert into offers (user_id,user_name,request,message) values (%s,%s,%s,%s)
        """,(user["id"],user["user_name"],post.request,post.message)
        )

@app.post("/postinbox")
def post_inbox(post:inboxPost,user: dict = Depends(load_user)):
    with pool.connection() as conn: 
        if user["role"] != "maintainer":
            m = conn.execute(
                "select id, user_name from users where role = 'maintainer'"
            ).fetchone()
            if m is None:
                raise HTTPException(503, "Maintainer unavailable")
            to_user = m["id"]
            receiver_name = m["user_name"]
        else:
            if post.to_user is None or not post.receiver_name:
                raise HTTPException(400, "Recipient required")
            to_user = post.to_user
            receiver_name = post.receiver_name
        return conn.execute("""
            insert into inbox (from_user,user_name,to_user,receiver_name,message) values (%s,%s,%s,%s,%s) returning *
            """,(user["id"],user["user_name"],to_user,receiver_name,post.message)
        ).fetchone() 


@app.get("/getinbox")
def getinbox(user: dict = Depends(load_user)):
    with pool.connection() as conn: 
        return conn.execute("""
            select * from inbox where from_user = %s or to_user = %s order by id desc
        """,(user["id"],user["id"])
        ).fetchall()

@app.get("/usernamecheck")
def username_check(user_name:str):
    RESERVED = {"agent", "maintainer", "handler", "system", "onefold", "admin", "root", "support", "staff", "mod", "moderator", "official"} 
    if user_name.strip().lower() in RESERVED:
        raise HTTPException(400, "That username is reserved.")
    with pool.connection() as conn: 
        response = conn.execute("""
            select user_name from users where lower(user_name) = %s  
        """,(user_name.strip().lower(),)
        ).fetchone()
        if response is None : 
            return {"user_name": user_name}
        else : 
            raise HTTPException(400, "That username is taken")

@app.post("/login")
def login(body: GoogleLogin, response: Response,user_name:str | None = None, origin: str = Header(),session: str | None = Cookie(default=None)):

    if origin != os.environ["APP_ORIGIN"]:
        raise HTTPException(403, "Invalid origin")

    try:
        g = id_token.verify_oauth2_token(
            body.credential,
            GoogleRequest(),
            os.environ["GOOGLE_CLIENT_ID"]
        )
    except TransportError:
        raise HTTPException(503, "Google temporarily unavailable")
    except (ValueError, GoogleAuthError):
        raise HTTPException(401, "Invalid Google token")

    if not g.get("sub") or not g.get("email") or not g.get("email_verified"):
        raise HTTPException(401, "Verified Google account required")
    
    with pool.connection() as conn:
        user_id = conn.execute("""
            select id,user_name from users where google_sub = %s
        """,(g["sub"],)
        ).fetchone()
        if user_id is None:
            if not user_name or not user_name.strip():
                return {"response":"signup"}
            try : 
                RESERVED = {"agent", "maintainer", "handler", "system", "onefold", "admin", "root", "support", "staff", "mod", "moderator", "official"} 
                if user_name.strip().lower() in RESERVED:
                    raise HTTPException(400, "That username is reserved.")
                user_id = conn.execute("""
                        insert into users (google_sub,user_name,email) 
                        values (%s,%s,%s)
                        returning id
                    """,(g["sub"],user_name.strip().lower(),g["email"])
                    ).fetchone()
            except psycopg.errors.UniqueViolation:
                raise HTTPException(409, "Email or Name already linked to another account")
        
        if session : 
            token_hash = sha256(session.encode()).hexdigest()
            conn.execute("""
                DELETE FROM sessions WHERE token_hash = %s
            """,(token_hash,)
            )

        token = token_urlsafe(32)
        token_hash = sha256(token.encode()).hexdigest()

        response.set_cookie(
        key="session",
        value=token,
        max_age=30 * 86400,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/"
    )
        conn.execute("""
            insert into sessions (user_id,token_hash,expires_at) values (%s,%s,NOW() + INTERVAL '30 days')
        """,(user_id["id"],token_hash)
        )

    return {"message": "Logged in"}

@app.post("/logout")
def logout(flag:bool, response:Response,session: str | None = Cookie(default=None),user: dict = Depends(load_user)):
    if session : 
        token_hash = sha256(session.encode()).hexdigest()
        with pool.connection() as conn: 
            if flag : 
                conn.execute("""
                    DELETE FROM sessions WHERE user_id = %s
                """,(user["id"],)
                )
            else : 
                conn.execute("""
                    DELETE FROM sessions WHERE token_hash = %s
                """,(token_hash,)
                )
    response.delete_cookie("session", path="/", secure=True, httponly=True)
    return {"message": "Logged out"}

'''
@app.post("/becomemember")
def membership(user: dict = Depends(load_user)):
    # do the payment and get confirmation then get sub_id from that 

    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        conn.execute("""
            INSERT INTO membership (sub_id,user_id,type,ends_in) values (%s,%s,%s,%s),
        """(sub_id,user["id"],month/year,NOW+month/year)
        )
        return {"status":"successful"}

@app.post("/updatemembership")
def update_membership(user: dict = Depends(load_user)):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn :
        if cancel: 
            conn.execute("""
                DELETE FROM memberships where id = %s 
                """,(user["id"],)
        if update:
            conn.execute("""
                UPDATE memberships set (sub_id,type,ends_in) values (%s,%s,%s)
            """,(sub_id,month/year,NOW+month/year)
            )

def get("/member")
def member(user: dict = Depends(load_user)):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        membership = conn.execute("""
            select * from memberships where user_id = %s
        """,(user["id"],)
        ).fetchone()
        if membership is None : 
            return {"response":"no"}
        else : 
            if membership["expires_at"] > NOW():
                conn.execute("""
                    DELETE FROM memberships where user_id = %s 
                """,(user["id"],)
                return {"response":"expired"}
        return{"response":"yes","type":membership["type"],"ends_in":membership["expires_at"]-NOW()}
'''

