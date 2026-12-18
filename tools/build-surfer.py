"""Bake CC0 MakeHuman hm08 body into indexed geometry and smooth joint weights.
Run with uv run --with numpy tools/build-surfer.py path/to/base.obj.
"""
import sys
import numpy as np
verts, faces = [], []
for line in open(sys.argv[1]):
    if line.startswith('v '):
        verts.append(list(map(float,line.split()[1:])))
    if line.startswith('g '):
        body=line.strip()=='g body'
    if line.startswith('f ') and body:
        f=[int(x.split('/')[0])-1 for x in line.split()[1:]]
        for i in range(2,len(f)):
            faces.append([f[0],f[i-1],f[i]])
f=np.array(faces)
v=np.array(verts[:f.max()+1])
X,y,z=v.T
x=abs(X)
side=(X>0)*6
arm=(x>np.clip(1.45+(5-y)*.28,1.3,2.22))&(y>0)&(y<5.55)
leg=y<.42
joint=np.where(arm,2+side+(x-z*.1>3.12).astype(int),np.where(leg,4+side+(y<-3.65).astype(int)+(y<-7.36).astype(int),np.where(y>5.85,1,0)))
colors=np.where(y<1.47,0x0b1926,0xf04416)
colors=np.where((y<1.6)&(y>1.43),0x181a20,colors)
colors=np.where((y<-7.15)|(y>5.8)|(arm&(x>3.05)),0x995132,colors)
colors=np.where((y>7.38+.34*z+.12*np.sin(x*11))|((y>6.84)&(z<.34)),0x231712,colors)
w=np.eye(14)[joint]
a,b,c=f.T
i=np.concatenate([a,b,b,c,c,a]);j=np.concatenate([b,a,c,b,a,c])
for _ in range(8):
    total=np.zeros_like(w)
    np.add.at(total,i,w[j])
    w=.36*w+.64*total/np.bincount(i)[:,None]
idx=np.argsort(-w)[:,:4]
weights=np.take_along_axis(w,idx,axis=1)
weights/=weights.sum(axis=1)[:,None]
with open('public/surfer.bin','wb') as out:
    for arr,dtype in [(np.array([len(v)]),'u4'),(v*.105,'f4'),(idx,'u1'),(weights*255+.5,'u1'),(colors,'u4'),(f,'u2')]:
        arr.astype(dtype).tofile(out)
