"""Shared archive inventory. Include explicit public project paths only."""
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
TOP=['.env.example','.gitignore','LICENSE','NOTICE','README.md','Gemini交付.md','package.json','package-lock.json']
DIRS=['cli','core','data','dist','docs','mcp','scripts','sdk','tests','vendor','web']
def files():
    result=[ROOT/p for p in TOP]
    for name in DIRS:
        result.extend(p for p in (ROOT/name).rglob('*') if p.is_file() and not any(x.startswith('.') or x=='__pycache__' for x in p.relative_to(ROOT).parts))
    for p in result:
        if p.is_symlink() or not p.is_file():raise ValueError('Unexpected release entry: '+str(p.name))
    return sorted(result,key=lambda p:p.relative_to(ROOT).as_posix())
