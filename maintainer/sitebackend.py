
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
def home():
    return FileResponse(STATIC / "index.html")

class contributionsPost(BaseModel):
    offerings_id : int
    user_name : str
    content : str

@app.get("/offers")
def get_offers():
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute("""
            select * from offers order by id
        """
        ).fetchall()

@app.post("/query")
def postquery(query:str):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute("""
            insert into maintainer (author,content) values (%s,%s) returning *
        """,("maintainer",query)
        ).fetchone()

@app.get("/convo")
def getconvo():
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute("""
            select * from maintainer order by id 
        """
        ).fetchall()


@app.get("/gethandle")
def gethandle(limit : int = 50):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute("""
            select * from handoff order by id desc limit %s 
        """,(limit,)
        ).fetchall()

@app.post("/posthandle")
def posthandle(content:str):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute("""
            insert into handoff (author,content) values (%s,%s) returning *
        """,("handler",content)
        ).fetchone()

@app.post("/contributions")
def contributions(post:contributionsPost):
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        conn.execute("""
            insert into contributions (offerings_id,user_name,content) values (%s,%s,%s) 
        """,(post.offerings_id,post.user_name,post.content)
        )
