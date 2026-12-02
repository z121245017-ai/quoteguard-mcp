"""Write a review ZIP exclusively at the requested new path."""
import hashlib,runpy,sys,zipfile
from pathlib import Path
lib=runpy.run_path(str(Path(__file__).with_name('release-files.py')))
root=lib['ROOT'];files=lib['files']();target=Path(sys.argv[1])
manifest=''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.relative_to(root).as_posix()+'\n' for p in files)
(root/'SHA256SUMS').write_text(manifest)
with zipfile.ZipFile(target,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for p in files+[root/'SHA256SUMS']:
        name=p.relative_to(root).as_posix()
        z.write(p,name,compress_type=zipfile.ZIP_STORED if p.suffix in {'.tgz','.png','.jpg','.mp4'} else zipfile.ZIP_DEFLATED)
print(len(files)+1,'archive entries;',target.stat().st_size,'bytes;',hashlib.sha256(target.read_bytes()).hexdigest())
