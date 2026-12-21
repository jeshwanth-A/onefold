
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv 
import psycopg 
from psycopg.rows import dict_row
import os
from pydantic import BaseModel
    
load_dotenv(Path(__file__).resolve().parent.parent / ".env", interpolate=False)
STATIC = Path(__file__).resolve().parent / "static"
app = FastAPI()
app.mount("/static", StaticFiles(directory=STATIC), name="static")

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

