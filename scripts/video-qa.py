import datetime,json,math,re,subprocess
from pathlib import Path
root=Path(__file__).resolve().parent.parent
work=root/'.work/video'; doc=root/'docs'; out=doc/'receipts';out.mkdir(exist_ok=True)
video=doc/'demo_quoteguard_1080p.mp4';capture=json.loads((work/'capture.json').read_text());source=work/capture['source']
def require(condition,message):
    if not condition:raise ValueError(message)
def command(args):return subprocess.check_output(args)
probe=json.loads(command(['ffprobe','-v','error','-show_entries','stream=codec_name,width,height,r_frame_rate,pix_fmt,nb_frames:format=duration','-of','json',str(video)]))
stream=probe['streams'][0]
require((stream['width'],stream['height'],stream['codec_name'],stream['r_frame_rate'],stream['pix_fmt'])==(1920,1080,'h264','24/1','yuv420p'),'Invalid video stream specification')
require(75<=float(probe['format']['duration'])<=110,'Invalid video duration')
frames=[];tiny=[]
for i,t in enumerate([10,56,68]):
    call=['ffmpeg','-hide_banner','-loglevel','error','-ss',str(t),'-i',str(video),'-frames:v','1']
    band=command(call+['-vf','crop=1920:120:0:960','-pix_fmt','rgb24','-f','rawvideo','-'])
    require(len(band)==1920*120*3,'Incomplete subtitle crop')
    rows=[y for y in range(120) if max(band[y*5760:(y+1)*5760])>180]
    require(rows and min(rows)>=12 and max(rows)<109,'Subtitle outside safe band at '+str(t))
    cmp=subprocess.run(['ffmpeg','-hide_banner','-loglevel','info','-ss',str(t),'-i',str(video),'-ss',str(t),'-i',str(source),
        '-filter_complex','[0:v]crop=1920:960:0:0,format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]psnr','-frames:v','1','-f','null','-'],capture_output=True,text=True,check=True)
    match=re.findall(r'average:([0-9.]+|inf)',cmp.stderr)
    require(match,'Missing UI similarity measurement')
    psnr=float(match[-1]);require(psnr>=33,'UI crop differs from browser recording at '+str(t))
    png=work/('sample-'+str(i)+'.png')
    subprocess.run(call+['-vf','scale=720:405','-y',str(png)],check=True);tiny.append(png)
    frames.append(dict(time_seconds=t,ui_crop=[0,0,1920,960],ui_psnr_db=round(psnr,2),caption_light_pixel_rows=[960+min(rows),960+max(rows)]))
args=['ffmpeg','-loglevel','error','-y']
for p in tiny:args+=['-i',str(p)]
subprocess.run(args+['-filter_complex','vstack=inputs=3','-frames:v','1',str(out/'video-frames.jpg')],check=True)
(out/'video.json').write_text(json.dumps(dict(checked_at_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),probe=probe,samples=frames,ui_source='actual 1920x960 Chromium recording',caption_band=[0,960,1920,120]),indent=2)+'\n')
print(json.dumps(probe),frames)
