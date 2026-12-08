package com.smajpihub.mobile;
import android.content.Context;
import android.content.ComponentName;
import android.content.pm.PackageManager;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;
import java.util.Arrays;
public final class SeasonalIcons {
 private static final String[] NAMES={"original","christmas","new_year","ramadan","eid"};
 private static final java.util.concurrent.atomic.AtomicBoolean running=new java.util.concurrent.atomic.AtomicBoolean();
 public static void sync(Context context){
  Context app=context.getApplicationContext();
  if(!running.compareAndSet(false,true))return;
  new Thread(()->{ HttpsURLConnection connection=null;
   try{
    connection=(HttpsURLConnection)new URL("https://backend.smajpihub.com/seasonal-icon").openConnection();
    connection.setConnectTimeout(8000);connection.setReadTimeout(8000);connection.setInstanceFollowRedirects(false);
    if(connection.getResponseCode()!=200)return;
    String body;try(java.util.Scanner scanner=new java.util.Scanner(connection.getInputStream(),"UTF-8")){body=scanner.useDelimiter("\\A").hasNext()?scanner.next():"";}
    String icon=new JSONObject(body).getString("icon");if(!Arrays.asList(NAMES).contains(icon))return;
    PackageManager pm=app.getPackageManager();
    ComponentName target=new ComponentName(app.getPackageName(),app.getPackageName()+".Season_"+icon);
    if(pm.getComponentEnabledSetting(target)!=PackageManager.COMPONENT_ENABLED_STATE_ENABLED)pm.setComponentEnabledSetting(target,PackageManager.COMPONENT_ENABLED_STATE_ENABLED,PackageManager.DONT_KILL_APP);
    for(String name:NAMES){if(name.equals(icon))continue;ComponentName other=new ComponentName(app.getPackageName(),app.getPackageName()+".Season_"+name);if(pm.getComponentEnabledSetting(other)!=PackageManager.COMPONENT_ENABLED_STATE_DISABLED)pm.setComponentEnabledSetting(other,PackageManager.COMPONENT_ENABLED_STATE_DISABLED,PackageManager.DONT_KILL_APP);}
   }catch(Exception e){android.util.Log.w("SeasonalIcons","Sync unavailable",e);}finally{if(connection!=null)connection.disconnect();running.set(false);}
  }).start();
 }
}
