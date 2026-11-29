package kr.dongjak.safetyapp;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
@CapacitorPlugin(name="NativeIntegratedPreview")
public final class NativePreviewPlugin extends Plugin {
 @PluginMethod public void show(PluginCall call){((MainActivity)getActivity()).showSnapshot(call);}
 @PluginMethod public void checkComposite(PluginCall call){((MainActivity)getActivity()).checkComposite(call);}
 @PluginMethod public void camera(PluginCall call){((MainActivity)getActivity()).syncCamera(call);}
 @PluginMethod public void direct(PluginCall call){((MainActivity)getActivity()).enterDirect(call);}
 @PluginMethod public void updateSources(PluginCall call){((MainActivity)getActivity()).updateSources(call);}
 @PluginMethod public void hide(PluginCall call){getActivity().runOnUiThread(()->{((MainActivity)getActivity()).hideNative();call.resolve();});}
}
