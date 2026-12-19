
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

