package com.snip;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.util.AtomicFile;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** Android shell for the bundled shared editor. */
public class MainActivity extends Activity {
    static final String ORIGIN="https://appassets.androidplatform.net";
    static final String HOME=ORIGIN+"/assets/editor/index.html";
    static final int PICK=10,CREATE=11;
    WebView web;
    FrameLayout root;
    WebMessagePort port;
    // One storage owner across Activity recreation: old cleanup must not race a
    // new editor's imports, session commit, or export.
    static final ExecutorService STORAGE_WORKER=Executors.newSingleThreadExecutor();
    static final Set<MainActivity> liveEditors=new HashSet<>(); // STORAGE_WORKER only
    final ExecutorService worker=STORAGE_WORKER;
    final Set<String> pendingSources=new HashSet<>(), pendingExportFiles=new HashSet<>();
    String activeSource;
    Uri projectUri;
    final Map<String,ExportFile> exports=new HashMap<>();
    volatile boolean destroyed;
    Uri incoming;
    private Uri appUpdate;
    private long nextUpdateCheck;
    private boolean checkingForUpdate;
    long pickerId=-1,createId=-1;
    File createFile;
    boolean createProject;
    File directory(){File dir=new File(getFilesDir(),"shared-editor");if(!dir.exists()&&!dir.mkdirs())throw new IllegalStateException("Private storage unavailable");return dir;}
    AtomicFile sessionFile(){return new AtomicFile(new File(directory(),"session.json"));}
    @Override public void onCreate(Bundle state){
        super.onCreate(state);worker.execute(()->liveEditors.add(this));incoming=incomingUri(getIntent());
        boolean dark=(getResources().getConfiguration().uiMode&android.content.res.Configuration.UI_MODE_NIGHT_MASK)==android.content.res.Configuration.UI_MODE_NIGHT_YES;
        String appearance=getPreferences(0).getString("appearance","system");
        if(!"system".equals(appearance))dark="dark".equals(appearance);
        int canvas=startupCanvas(dark);getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(canvas));getWindow().setStatusBarColor(canvas);getWindow().setNavigationBarColor(canvas);
        getWindow().getDecorView().setSystemUiVisibility(dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        root=new FrameLayout(this);root.setBackgroundColor(canvas);
        root.setOnApplyWindowInsetsListener((view,insets)->{
            if(Build.VERSION.SDK_INT>=30){
                android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                view.setPadding(i.left,i.top,i.right,i.bottom);
                // The native container owns these insets; do not apply them again in the WebView.
                return WindowInsets.CONSUMED;
            }
            return insets;
        });
        if(Build.VERSION.SDK_INT>=30)getWindow().setDecorFitsSystemWindows(false);
        web=new WebView(this);web.setBackgroundColor(canvas);root.addView(web,new FrameLayout.LayoutParams(-1,-1));setContentView(root);
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(false);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setBlockNetworkLoads(true);settings.setCacheMode(WebSettings.LOAD_NO_CACHE);settings.setSupportMultipleWindows(false);settings.setJavaScriptCanOpenWindowsAutomatically(false);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags&android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0);
        web.setWebChromeClient(new WebChromeClient(){@Override public void onPermissionRequest(PermissionRequest request){request.deny();}});
        web.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){return localResource(request.getUrl());}
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                Uri uri=request.getUrl();
                // target="_blank" links arrive here as top-level navigations because
                // multiple windows are disabled. Keep remote pages outside the editor.
                if(request.isForMainFrame()&&request.hasGesture()&&"https".equals(uri.getScheme())
                        &&uri.getHost()!=null&&!"appassets.androidplatform.net".equals(uri.getHost())){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE));}
                    catch(ActivityNotFoundException error){Toast.makeText(MainActivity.this,"No browser available to open this link.",Toast.LENGTH_LONG).show();}
                }
                return true;
            }
            @Override public void onPageFinished(WebView view,String url){if(!HOME.equals(url)||destroyed)return;connect();}
            @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){new AlertDialog.Builder(MainActivity.this).setTitle("Editor stopped").setMessage("Reopen snip to restore your saved session. For very large images, try a smaller image.").setPositiveButton("Reopen",(d,w)->recreate()).show();return true;}
        });
        web.loadUrl(HOME);
    }
    @Override protected void onResume() {
        super.onResume();
        long now = SystemClock.elapsedRealtime();
        if (checkingForUpdate || now < nextUpdateCheck) return;
        checkingForUpdate = true;
        new Thread(() -> {
            try {
                android.content.pm.PackageInfo installed = getPackageManager().getPackageInfo(getPackageName(), 0);
                long installedVersion = Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : installed.versionCode;
                Uri available = AppUpdate.check(installedVersion);
                runOnUiThread(() -> finishUpdateCheck(available, true));
            } catch (Exception error) {
                runOnUiThread(() -> finishUpdateCheck(null, false));
            }
        }, "snip-update-check").start();
    }

    private void finishUpdateCheck(Uri available, boolean success) {
        if (destroyed) return;
        checkingForUpdate = false;
        nextUpdateCheck = SystemClock.elapsedRealtime() + TimeUnit.MINUTES.toMillis(success ? 60 : 5);
        if (success) {
            appUpdate = available;
            sendAppUpdate();
        }
    }

    private void sendAppUpdate() {
        if (port == null) return;
        try {
            JSONObject message = json("event", "appUpdate").put("payload", json("available", appUpdate != null));
            port.postMessage(new WebMessage(message.toString()));
        } catch (JSONException | IllegalStateException ignored) {
            // A reconnect will send the current status.
        }
    }

    int startupCanvas(boolean dark){
        try(InputStream input=getAssets().open("editor/theme-palettes.json")){
            JSONObject themes=new JSONObject(readText(input));String palette=getPreferences(0).getString("palette","wasabi");
            if(!themes.has(palette))palette="wasabi";
            return Color.parseColor(themes.getJSONObject(palette).getJSONArray(dark?"dark":"light").getString(0));
        }catch(Exception ignored){return dark?0xff181f26:0xfff6f9fb;}
    }
    private WebResourceResponse blocked(){return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
    WebResourceResponse localResource(Uri uri){
        if(!"https".equals(uri.getScheme())||!"appassets.androidplatform.net".equals(uri.getHost())||uri.getPort()!=-1)return blocked();
        String path=uri.getPath();if(path==null||path.contains("..")||path.contains("\\")||path.indexOf('\0')>=0)return blocked();
        try{
            InputStream input;String mime;
            if(path.equals("/assets/editor/platform/startup-preferences.js")){
                JSONObject preferences=new JSONObject().put("palette",getPreferences(0).getString("palette","wasabi")).put("appearance",getPreferences(0).getString("appearance","system"));
                input=new ByteArrayInputStream(("window.snipNativePreferences="+preferences.toString()+";").getBytes(StandardCharsets.UTF_8));mime="text/javascript";
            }
            else if(path.startsWith("/assets/editor/")){String asset=path.substring("/assets/".length());input=getAssets().open(asset);mime=(asset.endsWith(".mjs")||asset.endsWith(".js"))?"text/javascript":asset.endsWith(".css")?"text/css":asset.endsWith(".woff2")?"font/woff2":asset.endsWith(".ttf")?"font/ttf":asset.endsWith(".svg")?"image/svg+xml":asset.endsWith(".json")?"application/json":"text/html";}
            else if(path.startsWith("/data/")){String id=path.substring(6);input=new FileInputStream(sourceFile(id));mime="image/png";}
            else return blocked();
            Map<String,String> headers=new HashMap<>();headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");headers.put("Cross-Origin-Resource-Policy","same-origin");
            return new WebResourceResponse(mime,mime.startsWith("text/")?"UTF-8":null,200,"OK",headers,input);
        }catch(Exception error){return blocked();}
    }
    File sourceFile(String id)throws IOException{
        if("legacy.png".equals(id)){File file=new File(getFilesDir(),"source.png");if(file.isFile())return file;}
        if(id!=null&&id.matches("source-[a-f0-9-]{36}\\.png")){File file=new File(directory(),id);if(file.isFile())return file;}
        throw new FileNotFoundException("Image unavailable");
    }
    void connect(){
        if(port!=null)port.close();WebMessagePort[] channel=web.createWebMessageChannel();port=channel[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){@Override public void onMessage(WebMessagePort receiver,WebMessage message){
            try{String text=message.getData();if(text==null||text.length()>2200000)throw new IllegalArgumentException("Invalid request");JSONObject request=new JSONObject(text);long id=request.getLong("id");String op=request.getString("op");JSONObject payload=request.optJSONObject("payload");if(payload==null)payload=new JSONObject();dispatch(id,op,payload);}catch(Exception error){android.util.Log.w("Snip","Rejected invalid editor request");}
        }});
        web.postWebMessage(new WebMessage("snip-native-v1",new WebMessagePort[]{channel[1]}),Uri.parse(ORIGIN));
        sendAppUpdate();
    }
    interface Work{JSONObject run()throws Exception;}
    void work(long id,Work action){worker.execute(()->{try{reply(id,action.run(),null);}catch(Exception|OutOfMemoryError error){reply(id,null,error instanceof OutOfMemoryError?"This image is too large for available memory. Try a smaller image.":error.getMessage()==null?"Could not complete this operation.":error.getMessage());}});}
    void reply(long id,JSONObject payload,String error){runOnUiThread(()->{if(destroyed||port==null)return;try{JSONObject result=new JSONObject();result.put("id",id);if(error!=null)result.put("error",error);else result.put("payload",payload==null?new JSONObject():payload);port.postMessage(new WebMessage(result.toString()));}catch(Exception ignored){}});}
    static JSONObject json(String key,Object value)throws JSONException{return new JSONObject().put(key,value);}
    void dispatch(long id,String op,JSONObject payload)throws Exception{
        switch(op){
            case "openAppUpdate":
                if (appUpdate == null) {
                    reply(id, null, "No update is available.");
                    break;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, appUpdate).addCategory(Intent.CATEGORY_BROWSABLE));
                    reply(id, new JSONObject(), null);
                } catch (ActivityNotFoundException error) {
                    reply(id, null, "No browser available to download the update.");
                }
                break;
            case "haptic":
                web.performHapticFeedback("tick".equals(payload.optString("kind"))
                    ? android.view.HapticFeedbackConstants.CLOCK_TICK
                    : "delete".equals(payload.optString("kind"))
                    ? android.view.HapticFeedbackConstants.LONG_PRESS
                    : android.view.HapticFeedbackConstants.CONTEXT_CLICK);
                reply(id,new JSONObject(),null);
                break;
            case "sample":work(id,()->{
                String sourceId="source-"+UUID.randomUUID()+".png";
                File target=new File(directory(),sourceId);
                try(InputStream input=getAssets().open("editor/assets/sample-feed.25afb6cd3091.png");FileOutputStream output=new FileOutputStream(target)){copy(input,output);}
                catch(Exception error){target.delete();throw error;}
                pendingSources.add(sourceId);return descriptor(sourceId,"Sample feed");
            });break;
            case "getNotesSeen":reply(id,json("seen",getPreferences(0).getString("notesSeen","")),null);break;
            case "setNotesSeen":{
                String seen=payload.getString("id");
                if(!seen.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{2}")){reply(id,null,"Invalid update ID");break;}
                getPreferences(0).edit().putString("notesSeen",seen).commit();reply(id,new JSONObject(),null);break;
            }
            case "getAboutSeen":reply(id,json("seen",getPreferences(0).getBoolean("aboutSeen",false)),null);break;
            case "setAboutSeen":getPreferences(0).edit().putBoolean("aboutSeen",true).commit();reply(id,new JSONObject(),null);break;
            case "getGestureLearned":reply(id,json("learned",getPreferences(0).getBoolean("gestureLearned",false)),null);break;
            case "setGestureLearned":getPreferences(0).edit().putBoolean("gestureLearned",true).apply();reply(id,new JSONObject(),null);break;
            case "getPalette":reply(id,json("palette",getPreferences(0).getString("palette","wasabi")),null);break;
            case "setPalette":{
                String palette=payload.getString("palette");
                if(!Arrays.asList("persimmon","cool-blue","jade","plum-noir","wasabi").contains(palette)){reply(id,null,"Invalid palette");break;}
                getPreferences(0).edit().putString("palette",palette).apply();reply(id,new JSONObject(),null);break;
            }
            case "getAppearance":reply(id,json("appearance",getPreferences(0).getString("appearance","system")),null);break;
            case "setAppearance":{
                String appearance=payload.getString("appearance");
                if(!Arrays.asList("system","light","dark").contains(appearance)){reply(id,null,"Invalid appearance");break;}
                getPreferences(0).edit().putString("appearance",appearance).apply();
                boolean dark=payload.getBoolean("dark");String canvas=payload.optString("canvas","");int color=canvas.matches("#[0-9a-fA-F]{6}")?Color.parseColor(canvas):startupCanvas(dark);
                getWindow().setStatusBarColor(color);getWindow().setNavigationBarColor(color);web.setBackgroundColor(color);root.setBackgroundColor(color);
                getWindow().getDecorView().setSystemUiVisibility(dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
                reply(id,new JSONObject(),null);break;
            }

            case "bootstrap":work(id,()->bootstrap().put("reduceMotion",!android.animation.ValueAnimator.areAnimatorsEnabled()));break;
            case "open":
                if(pickerId>=0){reply(id,null,"A picker is already open.");break;}
                pickerId=id;
                try{openPicker(payload.optString("kind").equals("project"));}
                catch(Exception error){pickerId=-1;throw error;}
                break;
            case "readSourceChunk":work(id,()->{
                try(RandomAccessFile input=new RandomAccessFile(sourceFile(payload.getString("sourceId")),"r")){
                    long size=input.length(),offset=payload.getLong("offset");
                    if(size<=0||offset<0||offset>=size)throw new IOException("Invalid source chunk");
                    byte[] bytes=new byte[(int)Math.min(65536,size-offset)];
                    input.seek(offset);input.readFully(bytes);
                    return new JSONObject().put("size",size).put("data",Base64.encodeToString(bytes,Base64.NO_WRAP));
                }
            });break;
            case "adoptSource":work(id,()->{
                String sourceId=payload.getString("sourceId");sourceFile(sourceId);
                activeSource=sourceId;projectUri=payload.optString("projectUri").isEmpty()?null:Uri.parse(payload.getString("projectUri"));pendingSources.remove(sourceId);return new JSONObject();
            });break;
            case "releaseSource":work(id,()->{
                pendingSources.remove(payload.optString("sourceId"));cleanupFiles();return new JSONObject();
            });break;
            case "clearSession":work(id,()->{sessionFile().delete();new File(getFilesDir(),"source.png").delete();activeSource=null;projectUri=null;cleanupFiles();return new JSONObject();});break;
            case "saveSession":work(id,()->saveSession(payload));break;
            case "beginExport":work(id,()->{cleanupFiles();long size=payload.getLong("size");if(size<8||!exports.isEmpty())throw new IOException("An export is already in progress or empty.");String exportId=UUID.randomUUID().toString();ExportFile output=new ExportFile(new File(getCacheDir(),"snip-"+exportId+".png"),size);exports.put(exportId,output);return json("exportId",exportId);});break;
            case "exportChunk":work(id,()->{ExportFile output=exportFile(payload);byte[] bytes=Base64.decode(payload.getString("data"),Base64.DEFAULT);if(bytes.length>65536||output.written+bytes.length>output.size)throw new IOException("Invalid export chunk");output.stream.write(bytes);output.written+=bytes.length;return new JSONObject();});break;
            case "finishExport":finishExport(id,payload);break;
            case "cancelExport":work(id,()->{ExportFile output=exports.remove(payload.getString("exportId"));if(output!=null){try{output.stream.close();}finally{discardExport(output.file);}}return new JSONObject();});break;
            default:reply(id,null,"Unknown platform operation");
        }
    }
    void openPicker(boolean project){
        if(project){
            Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                .putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/x-snip","application/octet-stream"})
                .addCategory(Intent.CATEGORY_OPENABLE);
            startActivityForResult(picker,PICK);
            return;
        }
        boolean photoPicker=Build.VERSION.SDK_INT>=33 ||
            (Build.VERSION.SDK_INT>=30 && android.os.ext.SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R)>=2);
        if(photoPicker){
            try{
                startActivityForResult(new Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*"),PICK);
                return;
            }catch(ActivityNotFoundException unavailable){/* Older system providers use the image document picker. */}
        }
        startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*")
            .addCategory(Intent.CATEGORY_OPENABLE),PICK);
    }
    JSONObject descriptor(String sourceId,String name)throws JSONException{return new JSONObject().put("sourceId",sourceId).put("url",ORIGIN+"/data/"+sourceId).put("name",name);}
    JSONObject bootstrap()throws Exception{
        cleanupFiles();
        Uri pending=incoming;incoming=null;
        if(pending!=null)return new JSONObject().put("descriptor",importImage(pending));
        try(FileInputStream input=sessionFile().openRead()){JSONObject saved=new JSONObject(readText(input));sourceFile(saved.getString("sourceId"));return new JSONObject().put("descriptor",descriptor(saved.getString("sourceId"),saved.getJSONObject("state").optString("name","Screenshot")).put("projectUri",saved.optString("projectUri"))).put("session",saved.getJSONObject("state"));}
        catch(FileNotFoundException absent){/* First shared-editor launch: migrate 1.0–1.4 without changing source. */}
        File legacy=new File(getFilesDir(),"source.png");if(!legacy.isFile())return new JSONObject();
        SharedPreferences prefs=getPreferences(0);String color=String.format(Locale.ROOT,"#%06x",prefs.getInt("redactColor",Color.BLACK)&0xffffff);
        JSONObject state=new JSONObject().put("version",1).put("edits",new JSONArray(prefs.getString("cuts","[]"))).put("redo",new JSONArray(prefs.getString("redo","[]"))).put("mode",prefs.getBoolean("redact",false)?"redact":prefs.getBoolean("crop",false)?"crop":"cut").put("direction",prefs.getBoolean("vertical",false)?"vertical":"horizontal").put("redactColor",color).put("dirty",prefs.getBoolean("dirty",false));
        return new JSONObject().put("descriptor",descriptor("legacy.png","Screenshot")).put("session",state);
    }
    JSONObject saveSession(JSONObject payload)throws Exception{
        String sourceId=payload.getString("sourceId");sourceFile(sourceId);JSONObject state=payload.getJSONObject("state");if(state.getInt("version")!=1)throw new IOException("Unsupported session version");state.getJSONArray("edits");state.getJSONArray("redo");
        byte[] bytes=new JSONObject().put("sourceId",sourceId).put("state",state).put("projectUri",projectUri==null?"":projectUri.toString()).toString().getBytes(StandardCharsets.UTF_8);AtomicFile atomic=sessionFile();FileOutputStream output=null;try{output=atomic.startWrite();output.write(bytes);atomic.finishWrite(output);}catch(Exception error){if(output!=null)atomic.failWrite(output);throw error;}cleanupFiles();return new JSONObject();
    }
    JSONObject importImage(Uri uri)throws Exception{
        String displayName="";
        try(android.database.Cursor cursor=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){if(cursor!=null&&cursor.moveToFirst())displayName=cursor.getString(0);}catch(Exception ignored){}
        if(displayName.toLowerCase(Locale.ROOT).endsWith(".snip")) {
            JSONObject saved;
            try(InputStream input=getContentResolver().openInputStream(uri)){saved=new JSONObject(readText(input));}
            if(!saved.optString("format").equals("snip")||saved.optInt("version")!=1)throw new IOException("Invalid snip project");
            String image=saved.getString("image"),prefix="data:image/png;base64,";
            if(!image.startsWith(prefix))throw new IOException("Invalid project image");
            byte[] bytes=Base64.decode(image.substring(prefix.length()),Base64.DEFAULT);
            Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
            if(bitmap==null)throw new IOException("Invalid project image");
            String sourceId="source-"+UUID.randomUUID()+".png";
            try(FileOutputStream output=new FileOutputStream(new File(directory(),sourceId))){png(bitmap,output);}
            JSONObject state=saved.getJSONObject("state");
            pendingSources.add(sourceId);
            try{getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);}catch(SecurityException ignored){}
            return descriptor(sourceId,state.optString("name","Screenshot")).put("projectState",state).put("projectUri",uri.toString());
        }
        Bitmap bitmap=decode(uri);if(bitmap==null)throw new IOException("Could not open this image");String id="source-"+UUID.randomUUID()+".png";File target=new File(directory(),id);try(FileOutputStream output=new FileOutputStream(target)){png(bitmap,output);}catch(Exception error){target.delete();throw error;}
        String name="Screenshot";try(android.database.Cursor cursor=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){if(cursor!=null&&cursor.moveToFirst())name=cursor.getString(0);}catch(Exception ignored){}
        pendingSources.add(id);return descriptor(id,name);
    }
    Bitmap decode(Uri uri)throws IOException{
        if(Build.VERSION.SDK_INT>=28)return ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(),uri),(decoder,info,s)->{decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);decoder.setMutableRequired(true);});
        Bitmap bitmap;try(InputStream in=getContentResolver().openInputStream(uri)){BitmapFactory.Options options=new BitmapFactory.Options();options.inPreferredConfig=Bitmap.Config.ARGB_8888;bitmap=BitmapFactory.decodeStream(in,null,options);}if(bitmap==null)throw new IOException("Unsupported image");
        int orientation;try(InputStream in=getContentResolver().openInputStream(uri)){orientation=new android.media.ExifInterface(in).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION,1);}catch(Exception e){orientation=1;}
        Matrix matrix=new Matrix();switch(orientation){case 2:matrix.setScale(-1,1);break;case 3:matrix.setRotate(180);break;case 4:matrix.setScale(1,-1);break;case 5:matrix.setRotate(90);matrix.postScale(-1,1);break;case 6:matrix.setRotate(90);break;case 7:matrix.setRotate(270);matrix.postScale(-1,1);break;case 8:matrix.setRotate(270);break;}
        return matrix.isIdentity()?bitmap:Bitmap.createBitmap(bitmap,0,0,bitmap.getWidth(),bitmap.getHeight(),matrix,false);
    }
    static void png(Bitmap bitmap,OutputStream output)throws IOException{if(!bitmap.compress(Bitmap.CompressFormat.PNG,100,output))throw new IOException("Could not encode image");}
    static final class ExportFile{final File file;final FileOutputStream stream;final long size;long written;ExportFile(File file,long size)throws IOException{this.file=file;this.size=size;stream=new FileOutputStream(file);}}
    ExportFile exportFile(JSONObject payload)throws Exception{ExportFile output=exports.get(payload.getString("exportId"));if(output==null)throw new IOException("Export unavailable");return output;}
    void finishExport(long id,JSONObject payload){worker.execute(()->{
        ExportFile output=null;
        try{
            String exportId=payload.getString("exportId");
            output=exportFile(payload);output.stream.close();exports.remove(exportId);
            if(output.written!=output.size)throw new IOException("Incomplete PNG export");
            boolean project=payload.optBoolean("project",false);
            BitmapFactory.Options options=new BitmapFactory.Options();options.inJustDecodeBounds=true;
            BitmapFactory.decodeFile(output.file.getPath(),options);
            if(!project&&(options.outWidth<1||options.outHeight<1||!"image/png".equals(options.outMimeType)))throw new IOException("Invalid PNG export");
            File file=output.file;
            String action=payload.getString("action");
            if(!action.equals("share")&&!action.equals("save"))throw new IOException("Invalid export action");
            if(project&&!payload.optBoolean("saveAs")&&projectUri!=null){
                try{writeDestination(file,projectUri);reply(id,json("saved",true),null);}
                finally{discardExport(file);}
                return;
            }
            // Preserve ownership between finishing transfer and the UI picker.
            pendingExportFiles.add(file.getName());
            runOnUiThread(()->{
                if(destroyed){worker.execute(()->discardExport(file));return;}
                if(action.equals("share")){
                    try{
                        Uri uri=Uri.parse("content://com.snip.files/"+file.getName());
                        Intent share=new Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        share.setClipData(ClipData.newRawUri("snip image",uri));
                        startActivity(Intent.createChooser(share,"Share image"));
                        worker.execute(()->{
                            // A receiving app may open the URI after the chooser closes.
                            // A fresh export already has a recent write timestamp if
                            // refreshing it fails. Never delete a handed-off share here.
                            pendingExportFiles.remove(file.getName());
                            try{if(!file.setLastModified(System.currentTimeMillis()))android.util.Log.w("Snip","Could not refresh shared export timestamp");}
                            catch(Exception error){android.util.Log.w("Snip","Could not refresh shared export timestamp",error);}
                            cleanupFiles();
                        });
                        reply(id,json("saved",false),null);
                    }catch(Exception error){worker.execute(()->discardExport(file));reply(id,null,"Sharing unavailable");}
                }else{
                    if(createId>=0){worker.execute(()->discardExport(file));reply(id,null,"A save picker is already open");return;}
                    createId=id;createFile=file;createProject=project;
                    Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(project?"application/x-snip":"image/png").addCategory(Intent.CATEGORY_OPENABLE)
                        .putExtra(Intent.EXTRA_TITLE,payload.optString("filename","snip-"+new java.text.SimpleDateFormat("yyyy-MM-dd-HHmmss",Locale.US).format(new Date())+".png"));
                    try{startActivityForResult(intent,CREATE);}
                    catch(Exception error){createId=-1;createFile=null;worker.execute(()->discardExport(file));reply(id,null,"Save dialog unavailable");}
                }
            });
        }catch(Exception error){
            if(output!=null){exports.values().remove(output);try{output.stream.close();}catch(IOException ignored){}discardExport(output.file);}
            reply(id,null,error.getMessage());
        }
    });}
    void writeDestination(File file,Uri uri)throws IOException{
        try(InputStream input=new FileInputStream(file);OutputStream output=getContentResolver().openOutputStream(uri,"wt")){
            if(output==null)throw new IOException("Could not open destination");copy(input,output);
        }
    }
    void discardExport(File file){
        if(file==null)return;
        pendingExportFiles.remove(file.getName());deleteQuietly(file);
    }
    void deleteQuietly(File file){
        try{if(file.exists()&&!file.delete())android.util.Log.w("Snip","Temporary file cleanup will be retried");}
        catch(Exception error){android.util.Log.w("Snip","Temporary file cleanup will be retried",error);}
    }
    String committedSource()throws Exception{
        try(InputStream input=sessionFile().openRead()){
            JSONObject saved=new JSONObject(readText(input)),state=saved.getJSONObject("state");
            if(state.getInt("version")!=1)throw new IOException("Unsupported session version");
            state.getJSONArray("edits");state.getJSONArray("redo");
            String source=saved.getString("sourceId");sourceFile(source);return source;
        }
    }
    void cleanupFiles(){
        // All snapshots, lease changes and deletion effects run on STORAGE_WORKER.
        // Failure is housekeeping failure, never editing/session failure.
        try{
            Set<String> sourceLeases=new HashSet<>(),exportLeases=new HashSet<>();
            for(MainActivity editor:liveEditors){
                sourceLeases.addAll(editor.pendingSources);
                if(editor.activeSource!=null)sourceLeases.add(editor.activeSource);
                exportLeases.addAll(editor.pendingExportFiles);
                for(ExportFile output:editor.exports.values())exportLeases.add(output.file.getName());
            }
            String committed=null;
            try{committed=committedSource();}catch(Exception unknown){/* Keep sources if restoration cannot be established. */}
            File[] sources=directory().listFiles();
            List<String> names=new ArrayList<>();
            if(sources!=null)for(File file:sources)if(file.isFile())names.add(file.getName());
            for(String name:FileRetentionPolicy.obsoleteSources(names,committed,sourceLeases))deleteQuietly(new File(directory(),name));
            File[] cached=getCacheDir().listFiles();
            List<FileRetentionPolicy.CachedFile> files=new ArrayList<>();
            if(cached!=null)for(File file:cached)if(file.isFile())files.add(new FileRetentionPolicy.CachedFile(file.getName(),file.lastModified()));
            for(String name:FileRetentionPolicy.expiredExports(files,exportLeases,System.currentTimeMillis()))deleteQuietly(new File(getCacheDir(),name));
        }catch(Exception error){android.util.Log.w("Snip","Temporary file cleanup will be retried",error);}
    }
    static String readText(InputStream input)throws IOException{ByteArrayOutputStream bytes=new ByteArrayOutputStream();copy(input,bytes);return bytes.toString("UTF-8");}
    static void copy(InputStream input,OutputStream output)throws IOException{byte[] buffer=new byte[65536];int read;while((read=input.read(buffer))!=-1)output.write(buffer,0,read);}
    Uri incomingUri(Intent intent){
        if(intent==null)return null;
        if(Intent.ACTION_EDIT.equals(intent.getAction()))return intent.getData();
        if(Intent.ACTION_SEND.equals(intent.getAction()))return intent.getParcelableExtra(Intent.EXTRA_STREAM);
        return null;
    }
    @Override public void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);Uri uri=incomingUri(intent);if(uri==null)return;if(port==null){incoming=uri;return;}worker.execute(()->{try{JSONObject descriptor=importImage(uri);runOnUiThread(()->{if(!destroyed&&port!=null)try{port.postMessage(new WebMessage(new JSONObject().put("event","import").put("payload",descriptor).toString()));}catch(Exception ignored){}});}catch(Exception error){runOnUiThread(()->Toast.makeText(this,"Could not open this image",Toast.LENGTH_LONG).show());}});}
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==PICK){
            long id=pickerId;pickerId=-1;if(id<0)return;
            if(result==RESULT_OK&&data!=null&&data.getData()!=null)work(id,()->importImage(data.getData()));
            else try{reply(id,json("canceled",true),null);}catch(Exception ignored){}
        }else if(request==CREATE){
            long id=createId;File file=createFile;boolean project=createProject;createId=-1;createFile=null;createProject=false;if(id<0)return;
            work(id,()->{
                try{
                    if(result!=RESULT_OK||data==null||data.getData()==null)return json("canceled",true);
                    Uri target=data.getData();
                    writeDestination(file,target);
                    if(project){
                        try{getContentResolver().takePersistableUriPermission(target,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);}catch(SecurityException ignored){}
                        projectUri=target;
                    }
                    return json("saved",true);
                }finally{discardExport(file);}
            });
        }
    }
    @Override public void onBackPressed(){web.evaluateJavascript("(()=>{const d=document.querySelector('dialog[open]');if(d){d.close();return true}return false})()",result->{if(!"true".equals(result))finish();});}
    @Override protected void onDestroy(){destroyed=true;if(port!=null)port.close();web.destroy();
        worker.execute(()->{
            for(ExportFile output:exports.values()){try{output.stream.close();}catch(IOException ignored){}deleteQuietly(output.file);}
            exports.clear();
            for(String name:new HashSet<>(pendingExportFiles))deleteQuietly(new File(getCacheDir(),name));
            pendingExportFiles.clear();pendingSources.clear();activeSource=null;
            liveEditors.remove(this);cleanupFiles();
        });
        super.onDestroy();}
}
