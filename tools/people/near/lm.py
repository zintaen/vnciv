import sys, numpy as np, cv2, mediapipe as mpp
from mediapipe.tasks import python as P; from mediapipe.tasks.python import vision as Vv
D=Vv.FaceLandmarker.create_from_options(Vv.FaceLandmarkerOptions(base_options=P.BaseOptions(model_asset_path="mp/face_landmarker.task",delegate=P.BaseOptions.Delegate.CPU),num_faces=1,min_face_detection_confidence=.2,min_face_presence_confidence=.2))
def marks(p):
    im=cv2.cvtColor(cv2.imread(p),cv2.COLOR_BGR2RGB); r=D.detect(mpp.Image(image_format=mpp.ImageFormat.SRGB,data=im)); 
    return None if not r.face_landmarks else np.array([[q.x*im.shape[1],q.y*im.shape[0]] for q in r.face_landmarks[0]])
if __name__=="__main__":
    a,b=marks("g/c_f.png"),marks("g/p_f1.png"); print(a is None,b is None); d=np.linalg.norm(a-b,axis=1); print(d.mean(),d.max(),(b-a).mean(0))
    a=marks("g/c_l.png"); print("l",a is None)
