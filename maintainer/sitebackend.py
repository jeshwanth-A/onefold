
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv 
import psycopg 
from psycopg.rows import dict_row
import os
from pydantic import BaseModel
    
load_dotenv()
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

@app.get("/activity")
def get_activity():
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn:
        return conn.execute("""
            select * from activity order by id desc
        """).fetchall()

@app.get("/offers")
def get_offers():
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute("""
            select * from offers order by id desc
        """
        ).fetchall()

@app.get("/approvals")
def get_approvals(tablename:str):
    if tablename not in ["discussions","offerings","worksnaps"]:
        return {"error":"table_name_unavailable"}
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        return conn.execute(f"""
            select * from {tablename} where approval = 'unchecked' order by id desc
        """
        ).fetchall()

class approvalPost(BaseModel):
    tablename:str
    flag:bool
    id : int 

@app.post("/approval")
def post_approval(post:approvalPost):
    if post.tablename not in ["discussions","offerings","worksnaps"]:
        return {"error":"table_name_unavailable"}
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn : 
        if post.flag :
            approve = 'passed'
        else : 
            approve = 'failed'
        return conn.execute(f"""
                UPDATE {post.tablename} SET approval = %s WHERE id = %s and approval = 'unchecked' returning approval
        """,(approve, post.id)
        ).fetchone()
        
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
        user_id = conn.execute("""
            select id from users where user_name = %s 
        """,(post.user_name,)
        ).fetchone()
        conn.execute("""
            insert into contributions (offerings_id,user_id,user_name,content) values (%s,%s,%s,%s) 
        """,(post.offerings_id,user_id["id"],post.user_name,post.content)
        )

@app.get("/users")
def getusers():
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn :
        return conn.execute("""
            select user_name from users  
        """).fetchall()

