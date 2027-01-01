"""Owner-only local development login. Password is never saved or printed."""
import getpass, json, os, pathlib, sys, urllib.request, urllib.error
if len(sys.argv)!=2 or "@" not in sys.argv[1]: raise SystemExit("Usage: python3.10 owner-login.py your-account-email")
email=sys.argv[1].strip().lower()
password=getpass.getpass("Language Player password (not shown): ")
if not password:raise SystemExit("No password entered.")
base="https://languageplayer.io/api/python"
req=urllib.request.Request(base+"/auth/login",data=json.dumps({"email":email,"password":password}).encode(),headers={"User-Agent":"LanguagePlayer-MCP/0.1.0","Content-Type":"application/json"},method="POST")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args): return None
try:
    with urllib.request.build_opener(NoRedirect).open(req,timeout=20) as r:reply=json.load(r)
except urllib.error.HTTPError as e:raise SystemExit("Language Player sign-in failed (HTTP "+str(e.code)+").") from None
del password
user=reply.get("user") or {};token=reply.get("token")
if not token or not user.get("id") or (user.get("email") or "").lower()!=email:raise SystemExit("Account identity mismatch; nothing saved.")
directory=pathlib.Path.home()/".config/language-player-mcp-pilot"
directory.mkdir(mode=0o700,parents=True,exist_ok=True)
path=directory/"owner-session.json";temp=directory/"owner-session.new"
fd=os.open(temp,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,"w") as f:json.dump({"token":token,"email":email,"userId":str(user["id"])},f)
os.replace(temp,path)
print("Owner sign-in verified. Access token kept locally; no password or refresh token saved.")
