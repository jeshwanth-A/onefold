from dbschema import schema
from instructions import instructions
from dotenv import load_dotenv
from pathlib import Path 
import os 
import tomllib

agent_dir = Path(__file__).resolve().parent 
load_dotenv(agent_dir / ".env", interpolate=False)
project_code = os.environ["PROJECT_CODE"]

project_folder = agent_dir.parent / project_code 
load_dotenv(project_folder / ".env", interpolate=False)

with open(project_folder/"project.toml","rb") as f : 
    project = tomllib.load(f)

project_name = project["name"]
model =  project["model"]
effort = project["effort"]
max_context_size = project["max_context_size"]

project_location = f"~/{project_code}"
source_location = f"~/source/projects/agent/"

vm_user = os.environ["VM_USER"]
vm_port = os.environ["VM_PORT"]
vm_key = os.environ["VM_KEY_PATH"]
vm_host = os.environ["VM_HOST"]

agent_url = os.environ["DATABASE_URL_OF_AGENT"]
system_url = os.environ["DATABASE_URL_OF_SYSTEM"]
