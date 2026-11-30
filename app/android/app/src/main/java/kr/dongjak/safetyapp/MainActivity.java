package kr.dongjak.safetyapp;

import android.os.Bundle;
import android.graphics.Color;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import android.content.pm.ApplicationInfo;
import android.view.ViewGroup;
import android.view.View;
import android.view.TextureView;
import android.view.PixelCopy;
import android.graphics.Rect;
import android.os.Build;
import android.view.Gravity;
import android.widget.Button;
import android.widget.FrameLayout;
import com.getcapacitor.JSObject;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginCall;
import org.json.JSONArray;
import org.json.JSONObject;
import org.maplibre.android.MapLibre;
import org.maplibre.android.camera.CameraPosition;
import org.maplibre.android.geometry.LatLng;
import org.maplibre.android.maps.MapView;
import org.maplibre.android.maps.MapLibreMap;
import org.maplibre.android.maps.MapLibreMapOptions;
import org.maplibre.android.maps.Style;
import org.maplibre.android.style.sources.GeoJsonSource;
import org.maplibre.android.style.sources.Source;

public class MainActivity extends BridgeActivity {
    private MapView nativeView,stagingView;
    private MapLibreMap nativeMap,stagingMap;
    private boolean started,resumed,visible;
    private int generation=0;
    private PluginCall pending,directCall;
    private Button returnButton;
    private boolean webPausedForDirect;
    private CameraPosition latestCamera,directStartCamera;
    private final Handler handler=new Handler(Looper.getMainLooper());
    @Override public void onCreate(Bundle state) {
        registerPlugin(NativePreviewPlugin.class);
        super.onCreate(state);
        MapLibre.getInstance(this);
        if((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE)!=0)WebView.setWebContentsDebuggingEnabled(true);
    }
    private TextureView findTexture(View view){
        if(view instanceof TextureView)return (TextureView)view;
        if(view instanceof ViewGroup){
            ViewGroup group=(ViewGroup)view;
            for(int i=0;i<group.getChildCount();i++){TextureView found=findTexture(group.getChildAt(i));if(found!=null)return found;}
        }
        return null;
    }
    // Dongjak is a built-up urban map: a uniform texture is not a usable frame.
    // Test the actual texture, not only the SDK's render-complete callback.
    private boolean usableTexture(MapView view){
        TextureView texture=findTexture(view);
        if(texture==null||!texture.isAvailable())return false;
        Bitmap bitmap=texture.getBitmap(48,48);
        if(bitmap==null)return false;
        try{
            java.util.HashSet<Integer> colors=new java.util.HashSet<>();
            for(int y=4;y<44;y++)for(int x=4;x<44;x++){
                int p=bitmap.getPixel(x,y);
                if(Color.alpha(p)>200)colors.add((p&0x00FFFFFF)&0x00F0F0F0);
            }
            return colors.size()>=6;
        }finally{bitmap.recycle();}
    }
    // Unlike TextureView.getBitmap, PixelCopy(Window) captures the WebView
    // composited over Native. Refuse to report success for an opaque UI.
    void checkComposite(PluginCall call){
        runOnUiThread(()->{
            if(!visible||nativeView==null){call.reject("Native map not visible");return;}
            if(Build.VERSION.SDK_INT<26){call.reject("Composite verification requires Android 8");return;}
            verifyComposite(call,generation,0);
        });
    }
    private void verifyComposite(PluginCall call,int token,int attempt){
        if(token!=generation||!visible||nativeView==null){call.reject("Composite verification superseded");return;}
        WebView web=getBridge().getWebView();
        int[] origin=new int[2];web.getLocationInWindow(origin);
        int w=web.getWidth(),h=web.getHeight();
        if(w<=0||h<=0){call.reject("WebView not laid out");return;}
        Rect area=new Rect(origin[0]+(int)(w*.16),origin[1]+(int)(h*.36),origin[0]+(int)(w*.68),origin[1]+(int)(h*.72));
        TextureView texture=findTexture(nativeView);
        if(texture==null||!texture.isAvailable()){call.reject("Native texture unavailable");return;}
        int[] texOrigin=new int[2];texture.getLocationInWindow(texOrigin);
        int tw=texture.getWidth(),th=texture.getHeight();
        if(tw<=0||th<=0){call.reject("Native texture not laid out");return;}
        Bitmap reference=texture.getBitmap(192,192);
        if(reference==null){call.reject("Native texture capture failed");return;}
        Bitmap screenshot=Bitmap.createBitmap(64,64,Bitmap.Config.ARGB_8888);
        try{
            PixelCopy.request(getWindow(),area,screenshot,result->{
                boolean varied=false;
                try{
                    if(result==PixelCopy.SUCCESS){
                        java.util.HashMap<Integer,Integer> bins=new java.util.HashMap<>();
                        for(int y=0;y<64;y++)for(int x=0;x<64;x++){
                            int p=screenshot.getPixel(x,y)&0x00F8F8F8;
                            bins.put(p,bins.getOrDefault(p,0)+1);
                        }
                        int dominant=0;for(int count:bins.values())dominant=Math.max(dominant,count);
                        // Require spatial agreement with the underlying map,
                        // not merely varied pixels from UI buttons/labels.
                        java.util.HashMap<Integer,Integer> refBins=new java.util.HashMap<>();
                        int[] expected=new int[4096];boolean[] valid=new boolean[4096];
                        for(int y=0;y<64;y++)for(int x=0;x<64;x++){
                            int rx=(int)((area.left+(x+.5)*area.width()/64-texOrigin[0])*192/tw);
                            int ry=(int)((area.top+(y+.5)*area.height()/64-texOrigin[1])*192/th);
                            if(rx<0||rx>=192||ry<0||ry>=192)continue;
                            int i=y*64+x,p=reference.getPixel(rx,ry);expected[i]=p;valid[i]=true;
                            int key=p&0x00F0F0F0;refBins.put(key,refBins.getOrDefault(key,0)+1);
                        }
                        int mode=0,max=0;for(java.util.Map.Entry<Integer,Integer> e:refBins.entrySet())if(e.getValue()>max){max=e.getValue();mode=e.getKey();}
                        int informative=0,matched=0;
                        for(int y=1;y<63;y++)for(int x=1;x<63;x++){
                            int i=y*64+x;if(!valid[i])continue;
                            int p=expected[i],key=p&0x00F0F0F0;
                            if(colorDistance(key,mode)<30)continue;
                            informative++;
                            int q=screenshot.getPixel(x,y);
                            if(colorDistance(p,q)<=45)matched++;
                        }
                        Log.i("DJNativePreview","composite-samples informative="+informative+" matched="+matched);
                        varied=bins.size()>=5&&dominant<4014&&informative>=24&&matched>=Math.ceil(informative*.45);
                    }
                }finally{screenshot.recycle();reference.recycle();}
                if(token!=generation||!visible){call.reject("Composite verification superseded");return;}
                if(varied){Log.i("DJNativePreview","native-composite-verified");call.resolve();}
                else if(attempt<12)handler.postDelayed(()->verifyComposite(call,token,attempt+1),300);
                else{Log.e("DJNativePreview","native-composite-blank");call.reject("Native map is obscured by the WebView");}
            },handler);
        }catch(Exception e){screenshot.recycle();reference.recycle();call.reject("Composite capture failed",e);}
    }
    private int colorDistance(int a,int b){
        return Math.abs(Color.red(a)-Color.red(b))+Math.abs(Color.green(a)-Color.green(b))+Math.abs(Color.blue(a)-Color.blue(b));
    }
    private void disposeMapView(MapView view){
        if(view==null)return;
        if(resumed)view.onPause();
        if(started)view.onStop();
        ViewGroup parent=(ViewGroup)view.getParent();
        if(parent!=null)parent.removeView(view);
        view.onDestroy();
    }
    private void discardStaging(){
        MapView view=stagingView;stagingView=null;stagingMap=null;
        disposeMapView(view);
    }
    private void failSnapshot(int token,PluginCall call,String message,Exception error){
        if(token!=generation||pending!=call)return;
        pending=null;discardStaging();
        Log.e("DJNativePreview",message,error);
        // Keep the last fully rendered map visible until JS explicitly
        // elects fallback. Never reveal an empty/partly loaded surface.
        if(error==null)call.reject(message);else call.reject(message,error);
    }
    void showSnapshot(PluginCall call){
        runOnUiThread(()->{
            final int token=++generation;
            if(pending!=null){PluginCall old=pending;pending=null;old.reject("Native snapshot superseded");}
            discardStaging();pending=call;
            try{
                if(directCall!=null)throw new IllegalStateException("Direct mode active");
                latestCamera=readCamera(call);
                String json=call.getString("style");
                Log.i("DJNativePreview","snapshot-start chars="+(json==null?0:json.length())+" replacing="+visible);
                if(json==null||json.length()>35000000)throw new IllegalArgumentException("style snapshot too large");
                JSONArray images=call.getArray("images");
                WebView web=getBridge().getWebView();
                ViewGroup parent=(ViewGroup)web.getParent();
                // Texture-backed staging surface is below the old active map,
                // not hidden by visibility flags that could suspend rendering.
                final MapView view=new MapView(this,new MapLibreMapOptions().textureMode(true).localIdeographFontFamilyEnabled(true).localIdeographFontFamily(new String[]{"sans-serif","sans-serif-medium"}));
                stagingView=view;
                view.setClickable(false);view.onCreate(null);
                view.addOnDidFailLoadingMapListener(message->failSnapshot(token,call,"Native map load failed: "+message,null));
                parent.addView(view,0,new ViewGroup.LayoutParams(-1,-1));
                if(started)view.onStart();
                if(resumed)view.onResume();
                handler.postDelayed(()->failSnapshot(token,call,"Native style/frame load timed out",null),90000);
                view.getMapAsync(map->{
                    if(token!=generation||pending!=call||stagingView!=view)return;
                    stagingMap=map;Log.i("DJNativePreview","native-map-created");
                    map.getUiSettings().setAllGesturesEnabled(false);
                    map.getUiSettings().setCompassEnabled(false);
                    map.getUiSettings().setAttributionEnabled(false);
                    map.getUiSettings().setLogoEnabled(false);
                    if(latestCamera!=null)map.setCameraPosition(latestCamera);
                    map.setStyle(new Style.Builder().fromJson(json),style->{
                        if(token!=generation||pending!=call||stagingView!=view)return;
                        Log.i("DJNativePreview","native-style-loaded");
                        try{
                            if(images!=null)for(int i=0;i<images.length();i++){
                                JSONObject image=images.getJSONObject(i);
                                byte[] bytes=Base64.decode(image.getString("png"),Base64.DEFAULT);
                                Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
                                if(bitmap!=null)style.addImage(image.getString("id"),bitmap,image.optBoolean("sdf",false));
                            }
                            if(latestCamera!=null)map.setCameraPosition(latestCamera);
                            final MapView.OnDidFinishRenderingFrameListener[] listener=new MapView.OnDidFinishRenderingFrameListener[1];
                            listener[0]=(fully,encoding,rendering)->{
                                if(token!=generation||pending!=call||stagingView!=view)return;
                                if(!fully)return;
                                view.removeOnDidFinishRenderingFrameListener(listener[0]);
                                // Inspect the actual composited texture on the UI thread.
                                final Runnable[] verify=new Runnable[1];
                                verify[0]=()->{
                                    if(token!=generation||pending!=call||stagingView!=view)return;
                                    if(!usableTexture(view)){handler.postDelayed(verify[0],300);return;}
                                // Swap only after the new texture has a complete frame.
                                // Both surfaces share camera and parent bounds.
                                MapView old=nativeView;
                                nativeView=view;nativeMap=map;stagingView=null;stagingMap=null;
                                pending=null;visible=true;
                                web.setBackgroundColor(Color.TRANSPARENT);
                                if(old!=null){disposeMapView(old);Log.i("DJNativePreview","native-swap");}
                                Log.i("DJNativePreview","native-texture-verified");
                                Log.i("DJNativePreview","native-ready");call.resolve();
                                };
                                handler.post(verify[0]);
                            };
                            view.addOnDidFinishRenderingFrameListener(listener[0]);
                            view.invalidate();
                        }catch(Exception error){failSnapshot(token,call,"Native image synchronization failed: "+error.getMessage(),error);}
                    });
                });
            }catch(Exception error){failSnapshot(token,call,"Native preview failed: "+error.getMessage(),error);}
        });
    }
    private CameraPosition readCamera(PluginCall call){
        Double lat=call.getDouble("lat"),lng=call.getDouble("lng"),zoom=call.getDouble("zoom"),pitch=call.getDouble("pitch"),bearing=call.getDouble("bearing");
        if(lat==null||lng==null||zoom==null||pitch==null||bearing==null)throw new IllegalArgumentException("camera");
        return new CameraPosition.Builder().target(new LatLng(lat,lng)).zoom(zoom).tilt(pitch).bearing(bearing).build();
    }
    void syncCamera(PluginCall call){runOnUiThread(()->{try{latestCamera=readCamera(call);if(directCall==null){if(nativeMap!=null)nativeMap.setCameraPosition(latestCamera);if(stagingMap!=null)stagingMap.setCameraPosition(latestCamera);}call.resolve();}catch(Exception error){call.reject("camera",error);}});}
    void updateSources(PluginCall call){
        runOnUiThread(()->{
            try{
                if(!visible||nativeMap==null||nativeMap.getStyle()==null)throw new IllegalStateException("Native style unavailable");
                JSONObject changes=call.getObject("sources");
                if(changes==null)throw new IllegalArgumentException("sources");
                Style style=nativeMap.getStyle();
                java.util.Iterator<String> ids=changes.keys();
                // Validate all IDs before applying any updates.
                while(ids.hasNext()){
                    String id=ids.next();
                    Source source=style.getSource(id);
                    if(!(source instanceof GeoJsonSource))throw new IllegalArgumentException("Not a GeoJSON source: "+id);
                    String payload=changes.getString(id);
                    if(payload.length()>35000000)throw new IllegalArgumentException("Source too large: "+id);
                    new JSONObject(payload);
                }
                ids=changes.keys();
                while(ids.hasNext()){
                    String id=ids.next();
                    ((GeoJsonSource)style.getSource(id)).setGeoJson(changes.getString(id));
                }
                call.resolve();
            }catch(Exception error){call.reject("Native source update failed",error);}
        });
    }
    // Optional direct gesture comparison; restore the complete web UI on exit.
    void enterDirect(PluginCall call){
        runOnUiThread(()->{
            try{
                if(!visible||nativeMap==null||nativeView==null||directCall!=null){call.reject("Native comparison unavailable");return;}
                latestCamera=readCamera(call);
                nativeMap.setCameraPosition(latestCamera);
                directCall=call;directStartCamera=latestCamera;
                WebView web=getBridge().getWebView();
                web.setVisibility(View.INVISIBLE);
                web.onPause();webPausedForDirect=true;
                nativeView.setClickable(true);
                nativeMap.getUiSettings().setAllGesturesEnabled(true);
                returnButton=new Button(this);returnButton.setText("기존 화면으로 복귀");
                FrameLayout.LayoutParams params=new FrameLayout.LayoutParams(-2,-2,Gravity.TOP|Gravity.END);
                int margin=(int)(16*getResources().getDisplayMetrics().density);
                params.setMargins(margin,margin,margin,margin);
                addContentView(returnButton,params);
                returnButton.setOnClickListener(v->exitDirect(true));
                Log.i("DJNativePreview","direct-ready");
            }catch(Exception error){directCall=null;exitDirect(false);call.reject("Native direct mode failed",error);}
        });
    }
    private void exitDirect(boolean resolve){
        PluginCall call=directCall;directCall=null;
        if(returnButton!=null){ViewGroup parent=(ViewGroup)returnButton.getParent();if(parent!=null)parent.removeView(returnButton);returnButton=null;}
        if(nativeMap!=null){nativeMap.cancelTransitions();latestCamera=nativeMap.getCameraPosition();nativeMap.getUiSettings().setAllGesturesEnabled(false);}
        if(nativeView!=null)nativeView.setClickable(false);
        if(getBridge()!=null&&getBridge().getWebView()!=null){
            WebView web=getBridge().getWebView();
            if(webPausedForDirect){if(resumed)web.onResume();webPausedForDirect=false;}
            web.setVisibility(View.VISIBLE);
        }
        if(call!=null){
            if(resolve&&latestCamera!=null&&latestCamera.target!=null){
                JSObject p=new JSObject();
                p.put("lng",latestCamera.target.getLongitude());p.put("lat",latestCamera.target.getLatitude());
                p.put("zoom",latestCamera.zoom);p.put("pitch",latestCamera.tilt);p.put("bearing",latestCamera.bearing);
                boolean moved=directStartCamera!=null&&directStartCamera.target!=null&&(Math.abs(latestCamera.target.getLatitude()-directStartCamera.target.getLatitude())>0.000001||Math.abs(latestCamera.target.getLongitude()-directStartCamera.target.getLongitude())>0.000001||Math.abs(latestCamera.zoom-directStartCamera.zoom)>0.001);
                Log.i("DJNativePreview","direct-return moved="+moved);
                directStartCamera=null;call.resolve(p);
            }else call.reject("Native direct mode ended");
        }
    }
    @Override public void onBackPressed(){if(directCall!=null){exitDirect(true);return;}super.onBackPressed();}
    void hideNative(){
        if(directCall!=null)exitDirect(false);
        generation++;visible=false;
        if(pending!=null){PluginCall canceled=pending;pending=null;canceled.reject("Native snapshot superseded");}
        discardStaging();
        MapView old=nativeView;nativeView=null;nativeMap=null;disposeMapView(old);
        if(getBridge()!=null&&getBridge().getWebView()!=null)getBridge().getWebView().setBackgroundColor(Color.WHITE);
    }
    @Override public void onStart(){super.onStart();started=true;if(nativeView!=null)nativeView.onStart();if(stagingView!=null)stagingView.onStart();}
    @Override public void onResume(){super.onResume();resumed=true;if(nativeView!=null)nativeView.onResume();if(stagingView!=null)stagingView.onResume();}
    @Override public void onPause(){resumed=false;if(nativeView!=null)nativeView.onPause();if(stagingView!=null)stagingView.onPause();super.onPause();}
    @Override public void onStop(){started=false;if(nativeView!=null)nativeView.onStop();if(stagingView!=null)stagingView.onStop();super.onStop();}
    @Override public void onLowMemory(){super.onLowMemory();if(nativeView!=null)nativeView.onLowMemory();if(stagingView!=null)stagingView.onLowMemory();}
    @Override public void onDestroy(){handler.removeCallbacksAndMessages(null);hideNative();if(nativeView!=null)nativeView.onDestroy();nativeView=null;nativeMap=null;super.onDestroy();}
}
