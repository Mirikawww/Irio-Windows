#!/usr/bin/env python3
import getpass,os,shlex,tempfile,pathlib,pwd
if os.geteuid()!=0: raise SystemExit('Use sudo')
user=pwd.getpwnam('irionightly')
key=getpass.getpass('Responses API key (hidden): ').strip()
if not key or not key.isprintable(): raise SystemExit('Invalid key')
os.setgroups([]);os.setgid(user.pw_gid);os.setuid(user.pw_uid)
root=pathlib.Path(user.pw_dir)/'.config/irio-windows-nightly'
with tempfile.NamedTemporaryFile('w',dir=root,delete=False) as f:
 f.write('NIGHTLY_NOTES_API_URL=https://workbuddy.relithy.space/v1/responses\nNIGHTLY_NOTES_MODEL=deepseek-v4.1-flash\nNIGHTLY_NOTES_API_KEY='+shlex.quote(key)+'\n')
os.replace(f.name,root/'notes.env');print('Saved privately for irionightly')