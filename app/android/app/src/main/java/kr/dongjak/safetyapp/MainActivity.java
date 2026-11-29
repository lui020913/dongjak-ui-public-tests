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
    private MapView nativeView;
    private MapLibreMap nativeMap;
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
    void showSnapshot(PluginCall call){
        runOnUiThread(()->{
            try{
                hideNative();
                final int token=++generation;
                pending=call;
                latestCamera=readCamera(call);
                String json=call.getString("style");
                Log.i("DJNativePreview","snapshot-start chars="+(json==null?0:json.length()));
                if(json==null||json.length()>35000000)throw new IllegalArgumentException("style snapshot too large");
                JSONArray images=call.getArray("images");
                WebView web=getBridge().getWebView();
                if(nativeView==null){
                    ViewGroup parent=(ViewGroup)web.getParent();
                    nativeView=new MapView(this,new MapLibreMapOptions().textureMode(true).localIdeographFontFamilyEnabled(true).localIdeographFontFamily(new String[]{"sans-serif","sans-serif-medium"}));
                    nativeView.setVisibility(View.INVISIBLE);
                    nativeView.setClickable(false);
                    nativeView.onCreate(null);
                    nativeView.addOnDidFailLoadingMapListener(message->{
                        Log.e("DJNativePreview","Native map load failed: "+message);
                        if(pending!=null){PluginCall failed=pending;pending=null;hideNative();failed.reject("Native map load failed: "+message);}
                    });
                    parent.addView(nativeView,0,new ViewGroup.LayoutParams(-1,-1));
                    if(started)nativeView.onStart();
                    if(resumed)nativeView.onResume();
                }
                nativeView.setVisibility(View.VISIBLE);
                handler.postDelayed(()->{if(generation==token&&pending==call){Log.e("DJNativePreview","snapshot-timeout");pending=null;hideNative();call.reject("Native style/frame load timed out");}},90000);
                nativeView.getMapAsync(map->{
                    if(token!=generation)return;
                    nativeMap=map;Log.i("DJNativePreview","native-map-created");
                    map.getUiSettings().setAllGesturesEnabled(false);
                    map.getUiSettings().setCompassEnabled(false);
                    map.getUiSettings().setAttributionEnabled(false);
                    map.getUiSettings().setLogoEnabled(false);
                    if(latestCamera!=null)map.setCameraPosition(latestCamera);
                    map.setStyle(new Style.Builder().fromJson(json),style->{
                        if(token!=generation||pending!=call)return;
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
                                if(token!=generation||pending!=call){if(nativeView!=null)nativeView.removeOnDidFinishRenderingFrameListener(listener[0]);return;}
                                if(!fully)return;
                                nativeView.removeOnDidFinishRenderingFrameListener(listener[0]);
                                pending=null;visible=true;web.setBackgroundColor(Color.TRANSPARENT);Log.i("DJNativePreview","native-ready");call.resolve();
                            };
                            nativeView.addOnDidFinishRenderingFrameListener(listener[0]);
                            nativeView.invalidate();
                        }catch(Exception error){Log.e("DJNativePreview","Native image synchronization failed",error);pending=null;hideNative();call.reject("Native image synchronization failed: "+error.getMessage(),error);}
                    });
                });
            }catch(Exception error){Log.e("DJNativePreview","Native preview failed",error);pending=null;hideNative();call.reject("Native preview failed: "+error.getMessage(),error);}
        });
    }
    private CameraPosition readCamera(PluginCall call){
        Double lat=call.getDouble("lat"),lng=call.getDouble("lng"),zoom=call.getDouble("zoom"),pitch=call.getDouble("pitch"),bearing=call.getDouble("bearing");
        if(lat==null||lng==null||zoom==null||pitch==null||bearing==null)throw new IllegalArgumentException("camera");
        return new CameraPosition.Builder().target(new LatLng(lat,lng)).zoom(zoom).tilt(pitch).bearing(bearing).build();
    }
    void syncCamera(PluginCall call){runOnUiThread(()->{try{latestCamera=readCamera(call);if(nativeMap!=null&&directCall==null)nativeMap.setCameraPosition(latestCamera);call.resolve();}catch(Exception error){call.reject("camera",error);}});}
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
        if(nativeView!=null)nativeView.setVisibility(View.INVISIBLE);
        if(getBridge()!=null&&getBridge().getWebView()!=null)getBridge().getWebView().setBackgroundColor(Color.WHITE);
    }
    @Override public void onStart(){super.onStart();started=true;if(nativeView!=null)nativeView.onStart();}
    @Override public void onResume(){super.onResume();resumed=true;if(nativeView!=null)nativeView.onResume();}
    @Override public void onPause(){resumed=false;if(nativeView!=null)nativeView.onPause();super.onPause();}
    @Override public void onStop(){started=false;if(nativeView!=null)nativeView.onStop();super.onStop();}
    @Override public void onLowMemory(){super.onLowMemory();if(nativeView!=null)nativeView.onLowMemory();}
    @Override public void onDestroy(){handler.removeCallbacksAndMessages(null);hideNative();if(nativeView!=null)nativeView.onDestroy();nativeView=null;nativeMap=null;super.onDestroy();}
}
