package com.snip;

import android.app.*;
import android.os.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.provider.MediaStore;
import android.database.Cursor;
import android.view.MotionEvent;
import org.json.*;
import java.util.concurrent.*;
import java.io.*;

/** Exercises the actual bundled web editor through Android's offline WebView. */
public class EndToEndTest extends Instrumentation {
    int checks; MainActivity activity; boolean projectsOnly,restoreOnly,linksOnly,layoutOnly,controlsOnly,importsOnly,retentionOnly;
    void check(boolean value,String message){checks++;if(!value)throw new AssertionError(message);}
    @Override public void onCreate(Bundle args){super.onCreate(args);projectsOnly=args!=null&&"true".equals(args.getString("projects"));retentionOnly=args!=null&&"true".equals(args.getString("retention"));importsOnly=args!=null&&"true".equals(args.getString("imports"));controlsOnly=args!=null&&"true".equals(args.getString("controls"));layoutOnly=args!=null&&"true".equals(args.getString("layout"));restoreOnly=args!=null&&"true".equals(args.getString("restore"));linksOnly=args!=null&&"true".equals(args.getString("links"));start();}
    @Override public void onStart(){Bundle result=new Bundle();try{if(projectsOnly){projects();}else if(retentionOnly){retention();}else if(importsOnly){imports();}else if(controlsOnly){launch(main());controls();}else if(layoutOnly){launch(main());layout();}else if(linksOnly){launch(main());click("#settingsOpen");settingsLinks();check(activity.localResource(Uri.parse("https://example.com/a")).getStatusCode()==403,"External network remains blocked");check(getTargetContext().checkSelfPermission("android.permission.INTERNET")==android.content.pm.PackageManager.PERMISSION_DENIED,"No Internet permission added");}else if(restoreOnly)coldRestore();else runTests();result.putString("stream",projectsOnly?"PASS: "+checks+" assertions: project save, overwrite, Save As, reopen, restore and close.\n":retentionOnly?"PASS: "+checks+" assertions: source retention, failed commit safety, corrupt-session recovery, save cleanup and shared export grace.\n":importsOnly?"PASS: "+checks+" assertions: ordered native imports, export isolation, persisted source pairing and import failure recovery.\n":controlsOnly?"PASS: "+checks+" assertions: drawer toggles, native tab dragging, animated Fit, elastic zoom, handle clearance.\n":layoutOnly?"PASS: "+checks+" assertions: native editor fills WebView without duplicate bottom spacing.\n":linksOnly?"PASS: "+checks+" assertions: both settings links launch external browser, editor preserved, offline restrictions retained.\n":"PASS: "+checks+" assertions: bundled shared editor, legacy migration, Android share import, cut/crop, editable opaque redactions, undo/redo, private persistence, PNG export and blocked network.\n");finish(Activity.RESULT_OK,result);}catch(Throwable t){result.putString("stream","FAIL: "+android.util.Log.getStackTraceString(t));finish(Activity.RESULT_CANCELED,result);}}
    Intent imageIntent(String name,int width,int height,int color)throws Exception{
        File file=new File(getTargetContext().getCacheDir(),"snip-"+name+".png");
        Bitmap image=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888);image.eraseColor(color);
        try(OutputStream output=new FileOutputStream(file)){MainActivity.png(image,output);}image.recycle();
        return new Intent(Intent.ACTION_EDIT).setClass(getTargetContext(),MainActivity.class)
            .setDataAndType(Uri.parse("content://com.snip.files/"+file.getName()),"image/png")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }
    void incoming(Intent intent){runOnMainSync(()->activity.onNewIntent(intent));}
    void imports()throws Exception{
        Intent initial=imageIntent("import-initial",64,80,0xff112233);
        Intent first=imageIntent("import-first",80,100,0xff445566);
        Intent second=imageIntent("import-second",120,140,0xff778899);
        launch(initial);
        // Hold the first real image decode after the native message has arrived.
        // A second ACTION_EDIT must queue, rather than replace/adopt out of order.
        js("window.testImportEvents=0;window.addEventListener('snap-import',()=>window.testImportEvents++);window.testConfirms=0;window.confirm=()=>{window.testConfirms++;return true};window.testNativeImage=window.Image;window.Image=function(){const image=new testNativeImage();window.Image=testNativeImage;Object.defineProperty(image,'onload',{set(fn){image.addEventListener('load',()=>{window.testReleaseDecode=()=>fn.call(image);window.testDecodeHeld=true},{once:true})}});return image}");
        incoming(first);await("window.testDecodeHeld");incoming(second);await("window.testImportEvents===2");
        check("64".equals(js("document.querySelector('#canvas').width")),"Queued image cannot overtake held decode");
        check("true".equals(js("document.querySelector('#open').disabled")),"Editor stays busy throughout queued imports");
        js("window.testReleaseDecode()");await("!document.querySelector('#open').disabled && document.querySelector('#canvas').width===120");flush();
        check("[119,136,153,255]".equals(js("Array.from(document.querySelector('#canvas').getContext('2d').getImageData(0,0,1,1).data)")),"Last incoming image owns the final pixels");
        check(edits().length()==0,"Incoming image has fresh history");
        Context context=getTargetContext();
        JSONObject record;try(InputStream input=new FileInputStream(new File(context.getFilesDir(),"shared-editor/session.json"))){record=new JSONObject(MainActivity.readText(input));}
        check(BitmapFactory.decodeFile(activity.sourceFile(record.getString("sourceId")).getPath()).getWidth()==120,"Persisted source matches final imported document");
        check(record.getJSONObject("state").getString("name").contains("import-second"),"Persisted name matches final source");

        js("window.testConfirms=0");
        click("#apply");await("!document.querySelector('.operation-overlay')");
        int exportHeight=Integer.parseInt(js("document.querySelector('#canvas').height"));
        check(state().getBoolean("dirty"),"Fixture has unsaved edits before export");
        ContentValues values=new ContentValues();values.put(MediaStore.Images.Media.DISPLAY_NAME,"snip-import-isolation.png");values.put(MediaStore.Images.Media.MIME_TYPE,"image/png");
        Uri saved=context.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values);
        check(saved!=null,"Isolated export destination available");
        IntentFilter filter=new IntentFilter(Intent.ACTION_CREATE_DOCUMENT);filter.addCategory(Intent.CATEGORY_OPENABLE);filter.addDataType("image/png");
        ActivityMonitor monitor=addMonitor(filter,new ActivityResult(Activity.RESULT_OK,new Intent().setData(saved)),true);
        try{
            js("window.testToBlob=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(...args){const canvas=this;HTMLCanvasElement.prototype.toBlob=testToBlob;window.testReleaseExport=()=>testToBlob.apply(canvas,args);window.testExportHeld=true}");
            click("#export");click("#save");await("window.testExportHeld");incoming(first);await("window.testImportEvents===3");
            check("120".equals(js("document.querySelector('#canvas').width")),"Incoming import waits while export is encoding");
            check("0".equals(js("window.testConfirms")),"Replacement warning waits for export outcome");
            js("window.testReleaseExport()");await("!document.querySelector('#open').disabled && document.querySelector('#canvas').width===80");flush();
            check(monitor.getHits()==1,"Export uses native destination picker");
            Bitmap exported;try(InputStream input=context.getContentResolver().openInputStream(saved)){exported=BitmapFactory.decodeStream(input);}
            check(exported!=null&&exported.getWidth()==120&&exported.getHeight()==exportHeight,"Export contains the document that initiated it");
            check(exported.getPixel(0,0)==0xff778899,"Export retains original document pixels");
            check("1".equals(js("window.testConfirms")),"PNG export still warns before discarding the editable project");
        }finally{removeMonitor(monitor);}
        js("window.dispatchEvent(new CustomEvent('snap-import',{detail:{url:'https://appassets.androidplatform.net/data/missing.png',name:'broken'}}))");
        await("!document.querySelector('#open').disabled && document.querySelector('#toast').textContent.includes('Could not open')");
        check("80".equals(js("document.querySelector('#canvas').width")),"Failed import preserves current document");
        incoming(second);await("!document.querySelector('#open').disabled && document.querySelector('#canvas').width===120");flush();
        check(edits().length()==0,"Import after failure succeeds with clean history");
        finishActivity();launch(main());
        check("120".equals(js("document.querySelector('#canvas').width")),"Final import restores after activity restart");
    }
    <T> T storage(Callable<T> action)throws Exception{return activity.worker.submit(action).get(15,TimeUnit.SECONDS);}
    File retentionFixture(File directory,String prefix)throws Exception{
        File file=new File(directory,prefix+java.util.UUID.randomUUID()+".png");
        try(OutputStream output=new FileOutputStream(file)){MainActivity.png(fixture(),output);}return file;
    }
    java.util.Set<String> cachedExports()throws Exception{
        return storage(()->{
            java.util.Set<String> names=new java.util.HashSet<>();
            for(File file:getTargetContext().getCacheDir().listFiles())
                if(file.getName().matches("snip-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\.png"))names.add(file.getName());
            return names;
        });
    }
    void retention()throws Exception{
        Intent initial=imageIntent("retention-initial",64,80,0xff112233);
        Intent replacement=imageIntent("retention-pending",96,120,0xff445566);
        launch(initial);
        String committed=storage(()->activity.committedSource());
        JSONObject pending=storage(()->activity.importImage(replacement.getData()));
        String pendingId=pending.getString("sourceId");
        File orphan=storage(()->retentionFixture(activity.directory(),"source-"));
        storage(()->{activity.cleanupFiles();return null;});
        check(!orphan.exists(),"Unreferenced source is pruned after a known session commit");
        check(storage(()->activity.sourceFile(committed).isFile()),"Committed source survives cleanup");
        check(storage(()->activity.sourceFile(pendingId).isFile()),"Queued import source survives cleanup");

        // Force an actual AtomicFile startWrite failure while a replacement is active.
        JSONObject state=state();
        File obstruction=new File(activity.directory(),"session.json.new");
        check(obstruction.mkdir(),"Failed-commit fixture available");
        boolean failed=storage(()->{
            activity.activeSource=pendingId;activity.pendingSources.remove(pendingId);
            try{activity.saveSession(new JSONObject().put("sourceId",pendingId).put("state",state));return false;}
            catch(IOException expected){return true;}
        });
        check(failed,"Replacement session write fails without committing");
        check(obstruction.delete(),"Failed-commit fixture removed");
        storage(()->{activity.cleanupFiles();return null;});
        check(storage(()->activity.committedSource().equals(committed)),"Failed save retains old session reference");
        check(storage(()->activity.sourceFile(committed).isFile()),"Failed save never deletes last restorable source");
        check(storage(()->activity.sourceFile(pendingId).isFile()),"Unsaved active replacement remains usable");
        storage(()->{activity.activeSource=committed;activity.cleanupFiles();return null;});
        check(!new File(activity.directory(),pendingId).exists(),"Abandoned replacement is reclaimed once no longer active");

        File unknown=storage(()->retentionFixture(activity.directory(),"source-"));
        String saved=storage(()->{try(InputStream input=activity.sessionFile().openRead()){return MainActivity.readText(input);}});
        storage(()->{try(OutputStream output=new FileOutputStream(new File(activity.directory(),"session.json"))){output.write('{');}activity.cleanupFiles();return null;});
        check(unknown.exists(),"Unreadable session disables source deletion");
        storage(()->{try(OutputStream output=new FileOutputStream(new File(activity.directory(),"session.json"))){output.write(saved.getBytes(java.nio.charset.StandardCharsets.UTF_8));}activity.cleanupFiles();return null;});
        check(!unknown.exists(),"Cleanup resumes once session is readable");

        click("#apply");await("!document.querySelector('.operation-overlay')");flush();
        js("window.testRejectedSource=null;window.confirm=()=>false;window.addEventListener('snap-import',e=>window.testRejectedSource=e.detail.sourceId,{once:true})");
        incoming(replacement);await("window.testRejectedSource && !document.querySelector('#open').disabled");
        String rejected=(String)new JSONTokener(js("window.testRejectedSource")).nextValue();
        check(!new File(activity.directory(),rejected).exists(),"Declined replacement releases and removes pending source");
        check(storage(()->!activity.pendingSources.contains(rejected)),"Declined import leaves no pending lease");
        check(storage(()->activity.committedSource().equals(committed)),"Declined import preserves current session");
        js("window.confirm=()=>true");

        long expired=System.currentTimeMillis()-FileRetentionPolicy.SHARE_GRACE_MS-10000;
        File aged=storage(()->retentionFixture(getTargetContext().getCacheDir(),"snip-"));
        File fresh=storage(()->retentionFixture(getTargetContext().getCacheDir(),"snip-"));
        File active=storage(()->retentionFixture(getTargetContext().getCacheDir(),"snip-"));
        File picking=storage(()->retentionFixture(getTargetContext().getCacheDir(),"snip-"));
        check(aged.setLastModified(expired)&&active.setLastModified(expired)&&picking.setLastModified(expired),"Expired export fixtures available");
        storage(()->{activity.exports.put("retention-active",new MainActivity.ExportFile(active,100));active.setLastModified(expired);activity.pendingExportFiles.add(picking.getName());activity.cleanupFiles();return null;});
        check(!aged.exists(),"Expired unleased export is pruned");
        check(fresh.exists(),"Fresh shared export retains its grace period");
        check(active.exists(),"Active transfer survives even with old timestamp");
        check(picking.exists(),"Destination-picker export survives even with old timestamp");
        storage(()->{MainActivity.ExportFile output=activity.exports.remove("retention-active");output.stream.close();activity.discardExport(active);activity.discardExport(picking);activity.discardExport(fresh);return null;});
        check(!active.exists()&&!picking.exists(),"Released failed/canceled export files are removed");

        java.util.Set<String> before=cachedExports();
        IntentFilter filter=new IntentFilter(Intent.ACTION_CREATE_DOCUMENT);filter.addCategory(Intent.CATEGORY_OPENABLE);filter.addDataType("image/png");
        ActivityMonitor cancel=addMonitor(filter,new ActivityResult(Activity.RESULT_CANCELED,null),true);
        try{click("#export");click("#save");await("!document.querySelector('#open').disabled");check(cancel.getHits()==1,"Native save cancellation exercised");}
        finally{removeMonitor(cancel);}
        check(cachedExports().equals(before),"Canceling Save PNG leaves no temporary export");

        ContentValues values=new ContentValues();values.put(MediaStore.Images.Media.DISPLAY_NAME,"snip-retention-destination.png");values.put(MediaStore.Images.Media.MIME_TYPE,"image/png");
        Uri destination=getTargetContext().getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values);
        check(destination!=null,"Native save destination available");
        ActivityMonitor success=addMonitor(filter,new ActivityResult(Activity.RESULT_OK,new Intent().setData(destination)),true);
        try{click("#export");click("#save");await("!document.querySelector('#open').disabled");check(success.getHits()==1,"Native save success exercised");}
        finally{removeMonitor(success);}
        check(cachedExports().equals(before),"Successful Save PNG removes temporary copy");
        try(InputStream input=getTargetContext().getContentResolver().openInputStream(destination)){check(BitmapFactory.decodeStream(input).getWidth()==64,"User destination remains intact after cleanup");}

        ActivityMonitor failure=addMonitor(filter,new ActivityResult(Activity.RESULT_OK,new Intent().setData(Uri.parse("content://com.snip.files/snip-readonly.png"))),true);
        try{click("#export");click("#save");await("!document.querySelector('#open').disabled");check(failure.getHits()==1,"Native save failure exercised");}
        finally{removeMonitor(failure);}
        check(cachedExports().equals(before),"Failed Save PNG removes temporary copy");

        ActivityMonitor share=addMonitor(new IntentFilter(Intent.ACTION_CHOOSER),new ActivityResult(Activity.RESULT_CANCELED,null),true);
        try{click("#export");click("#share");await("!document.querySelector('#open').disabled");check(share.getHits()==1,"Native sharing exercised");}
        finally{removeMonitor(share);}
        java.util.Set<String> after=cachedExports();after.removeAll(before);
        check(after.size()==1,"Share retains exactly its handed-off PNG");
        String shared=after.iterator().next();
        Uri uri=Uri.parse("content://com.snip.files/"+shared);
        finishActivity();launch(main());
        try(InputStream input=getTargetContext().getContentResolver().openInputStream(uri)){check(input.read()==137,"Shared URI remains readable after Activity restart");}
        File sharedFile=new File(getTargetContext().getCacheDir(),shared);
        check(sharedFile.setLastModified(expired),"Share grace expiration fixture available");
        storage(()->{activity.cleanupFiles();return null;});
        check(!sharedFile.exists(),"Handed-off PNG is pruned after grace expires");
        check(storage(()->activity.sourceFile(activity.committedSource()).isFile()),"Maintenance preserves final restorable source");
    }
    Uri projectDestination(String name){
        ContentValues values=new ContentValues();values.put(MediaStore.MediaColumns.DISPLAY_NAME,name);
        values.put(MediaStore.MediaColumns.MIME_TYPE,"application/x-snip");
        return getTargetContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);
    }
    JSONObject projectContents(Uri uri)throws Exception{
        try(InputStream in=getTargetContext().getContentResolver().openInputStream(uri)){return new JSONObject(MainActivity.readText(in));}
    }
    void saveProject(String selector)throws Exception{
        click(selector);await("!document.querySelector('#open').disabled");flush();
    }
    void projects()throws Exception{
        launch(imageIntent("project-fixture",64,80,0xff445566));
        Uri first=projectDestination("snip-project-first.snip"),second=projectDestination("snip-project-second.snip");
        check(first!=null&&second!=null,"Project destinations created");
        IntentFilter create=new IntentFilter(Intent.ACTION_CREATE_DOCUMENT);create.addCategory(Intent.CATEGORY_OPENABLE);create.addDataType("application/x-snip");
        ActivityMonitor picker=addMonitor(create,new ActivityResult(Activity.RESULT_OK,new Intent().setData(first)),true);
        saveProject("#saveProject");check(picker.getHits()==1,"First Save chooses a project file");
        check(projectContents(first).getJSONObject("state").getJSONArray("edits").length()==0,"Project contains original history");
        click("#apply");await("Snip.state().edits.length===1 && !document.querySelector('#open').disabled");
        saveProject("#saveProject");check(picker.getHits()==1,"Save overwrites without another picker");
        check(projectContents(first).getJSONObject("state").getJSONArray("edits").length()==1,"Same file contains updated history");removeMonitor(picker);
        ActivityMonitor canceled=addMonitor(create,new ActivityResult(Activity.RESULT_CANCELED,null),true);
        saveProject("#saveProjectAs");check(canceled.getHits()==1,"Save As requests a destination");
        saveProject("#saveProject");check(canceled.getHits()==1,"Canceled Save As retains original destination");removeMonitor(canceled);
        ActivityMonitor copy=addMonitor(create,new ActivityResult(Activity.RESULT_OK,new Intent().setData(second)),true);
        saveProject("#saveProjectAs");check(copy.getHits()==1,"Save As creates a second file");
        click("#undo");saveProject("#saveProject");check(copy.getHits()==1,"Later Save uses new destination");
        check(projectContents(first).getJSONObject("state").getJSONArray("edits").length()==1,"Save As preserves first file");
        check(projectContents(second).getJSONObject("state").getJSONArray("edits").length()==0,"Second file receives later edits");removeMonitor(copy);
        runOnMainSync(()->activity.finish());waitForIdleSync();launch(main());
        check(storage(()->second.equals(activity.projectUri)),"Session restore remembers project destination");
        click("#redo");saveProject("#saveProject");check(projectContents(second).getJSONObject("state").getJSONArray("edits").length()==1,"Restored Save updates same file");
        click("#closeProject");await("Snip.state()===null && !document.querySelector('#open').disabled");
        IntentFilter open=new IntentFilter(Intent.ACTION_OPEN_DOCUMENT);open.addCategory(Intent.CATEGORY_OPENABLE);open.addDataType("*/*");
        ActivityMonitor reopen=addMonitor(open,new ActivityResult(Activity.RESULT_OK,new Intent().setData(second)),true);
        click("#openProject");await("Snip.state() && !document.querySelector('#open').disabled");
        check(reopen.getHits()==1,"Projects Open uses document picker");check(edits().length()==1,"Reopened project restores history");removeMonitor(reopen);
        click("#undo");saveProject("#saveProject");check(projectContents(second).getJSONObject("state").getJSONArray("edits").length()==0,"Reopened Save updates original project");
        click("#closeProject");await("Snip.state()===null && !document.querySelector('#open').disabled");
        check(storage(()->!new File(activity.directory(),"session.json").exists()),"Close clears persistent session");
    }
    void layout()throws Exception{
        for(String mode:new String[]{"cut","crop","redact","resize"}){
            click("[data-mode='"+mode+"']");
            JSONObject bounds=object("(()=>{const a=document.querySelector('.app').getBoundingClientRect(),n=document.querySelector('.actions').getBoundingClientRect();return {height:innerHeight,app:a.height,bottom:n.bottom,scroll:document.documentElement.scrollHeight}})()");
            check(Math.abs(bounds.getDouble("app")-bounds.getDouble("height"))<1,mode+" fills measured WebView: "+bounds);
            check(Math.abs(bounds.getDouble("bottom")-bounds.getDouble("height"))<1,mode+" actions reach viewport bottom: "+bounds);
            check(bounds.getDouble("scroll")<=bounds.getDouble("height")+1,mode+" has no overflow: "+bounds);
        }
        screenshot("bottom-spacing");
    }
    void controls()throws Exception{
        if("true".equals(js("document.querySelector('#imageWrap').hidden"))) click("#emptySample");
        await("!document.querySelector('#imageWrap').hidden");
        click("[data-mode='crop']");
        for(String mode:new String[]{"cut","redact","resize"}){
            String tool="[data-mode='"+mode+"']";
            click(tool);await("document.querySelector('#drawerHandle').getAttribute('aria-expanded')==='true'");
            check(true,mode+" drawer opens when selected");
            click(tool);await("document.querySelector('#toolDrawer').clientHeight===0");
            check("true".equals(js("document.querySelector("+JSONObject.quote(tool)+").getAttribute('aria-pressed')==='true'")),mode+" stays selected with drawer hidden");
            click(tool);Thread.sleep(300);
            JSONObject rect=object("(()=>{const h=document.querySelector('#drawerHandle').getBoundingClientRect();return {x:(h.left+h.width/2)*devicePixelRatio,y:(h.top+h.height/2)*devicePixelRatio,height:document.querySelector('#toolDrawer').clientHeight*devicePixelRatio}})()");
            float x=(float)rect.getDouble("x"),y=(float)rect.getDouble("y");
            drag(new float[]{x,y},new float[]{x,y-(float)rect.getDouble("height")*.85f},false);
            await("document.querySelector('#toolDrawer').clientHeight===0");check(true,mode+" tab drag hides drawer");
            click("#drawerHandle");Thread.sleep(350);
            check("true".equals(js("(()=>{const i=document.querySelector('#imageWrap').getBoundingClientRect(),h=document.querySelector('#drawerHandle').getBoundingClientRect();return i.top-h.bottom>=11.5})()")),mode+" fitted image clears handle lip");
        }
        js("window.controlsFit=document.querySelector('#imageWrap').style.transform;document.querySelector('#stage').dispatchEvent(new WheelEvent('wheel',{deltaY:-600,clientX:180,clientY:350,bubbles:true,cancelable:true}));window.controlsZoom=document.querySelector('#imageWrap').style.transform;document.querySelector('#fit').click()");
        Thread.sleep(100);
        check("true".equals(js("document.querySelector('#imageWrap').style.transform!==window.controlsFit && document.querySelector('#imageWrap').style.transform!==window.controlsZoom")),"Fit animates through intermediate position");
        await("document.querySelector('#fit').hidden");Thread.sleep(350);
        check("true".equals(js("document.querySelector('#imageWrap').style.transform===window.controlsFit")),"Animated Fit returns to exact padded fit");
        js("document.querySelector('#stage').dispatchEvent(new WheelEvent('wheel',{deltaY:1800,clientX:180,clientY:350,bubbles:true,cancelable:true}))");
        check("true".equals(js("document.querySelector('#imageWrap').style.transform!==window.controlsFit")),"Zoom permits resisted undershoot");
        Thread.sleep(850);
        check("true".equals(js("document.querySelector('#imageWrap').style.transform===window.controlsFit && document.querySelector('#fit').hidden")),"Elastic zoom springs back to fitted state");
        screenshot("drawer-controls");
    }
    String js(String expression)throws Exception{
        CountDownLatch done=new CountDownLatch(1);String[] result={null};
        runOnMainSync(()->activity.web.evaluateJavascript(expression,value->{result[0]=value;done.countDown();}));
        if(!done.await(15,TimeUnit.SECONDS))throw new AssertionError("JavaScript timed out");return result[0];
    }
    JSONObject object(String expression)throws Exception{String value=js("JSON.stringify("+expression+")");return new JSONObject(value.equals("null")?"{}":(String)new JSONTokener(value).nextValue());}
    void await(String condition)throws Exception{for(int i=0;i<300;i++){if("true".equals(js("Boolean("+condition+")")))return;Thread.sleep(50);}throw new AssertionError("Timed out: "+condition+"; toast="+js("document.querySelector('#toast').textContent"));}
    void click(String selector)throws Exception{
        js("document.querySelector("+JSONObject.quote(selector)+").click()");
        // Mode changes animate the drawer (220ms), then refit the image (600ms).
        // Geometry-based touch fixtures must start after both have settled.
        Thread.sleep(selector.startsWith("[data-mode=")?900:350);
    }
    JSONObject state()throws Exception{return object("Snip.state()");}
    void flush()throws Exception{js("window.testFlushed=false;Snip.flush().then(()=>window.testFlushed=true)");await("window.testFlushed");}
    void launch(Intent intent)throws Exception{activity=(MainActivity)startActivitySync(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));await("window.Snip && Snip.state() && !document.querySelector('#open').disabled");flush();}
    void finishActivity()throws Exception{runOnMainSync(()->activity.finish());waitForIdleSync();Thread.sleep(200);}
    Intent main(){return new Intent(getTargetContext(),MainActivity.class);}
    Bitmap fixture(){Bitmap b=Bitmap.createBitmap(360,800,Bitmap.Config.ARGB_8888);for(int y=0;y<800;y++)for(int x=0;x<360;x++)b.setPixel(x,y,Color.rgb(x%256,y%256,(x+y)%256));return b;}
    void screenshot(String name)throws Exception{Bitmap b=getUiAutomation().takeScreenshot();try(OutputStream out=new FileOutputStream(new File(getTargetContext().getCacheDir(),name+".png"))){MainActivity.png(b,out);}}
    float[] position(float imageX,float imageY)throws Exception{
        JSONObject p=object("(()=>{const c=document.querySelector('#canvas'),r=c.getBoundingClientRect();return {x:(r.left+"+imageX+"*r.width/c.width)*devicePixelRatio,y:(r.top+"+imageY+"*r.height/c.height)*devicePixelRatio}})()");return new float[]{(float)p.getDouble("x"),(float)p.getDouble("y")};
    }
    void drag(float[] from,float[] to,boolean cancel)throws Exception{
        runOnMainSync(()->{long now=SystemClock.uptimeMillis();for(int i=0;i<4;i++){int action=i==0?MotionEvent.ACTION_DOWN:i==3?(cancel?MotionEvent.ACTION_CANCEL:MotionEvent.ACTION_UP):MotionEvent.ACTION_MOVE;float f=i/3f;MotionEvent event=MotionEvent.obtain(now,now+i*80,action,from[0]+(to[0]-from[0])*f,from[1]+(to[1]-from[1])*f,0);activity.web.dispatchTouchEvent(event);event.recycle();}});Thread.sleep(200);
    }
    void flickHandle(String selector,float imageX,float imageY)throws Exception {
        JSONObject rect=object("(()=>{const r=document.querySelector("+JSONObject.quote(selector)+").getBoundingClientRect();return {x:(r.left+r.width/2)*devicePixelRatio,y:(r.top+r.height/2)*devicePixelRatio}})()");
        float[] from={(float)rect.getDouble("x"),(float)rect.getDouble("y")},to=position(imageX,imageY);
        long down=SystemClock.uptimeMillis();
        for(int i=0;i<4;i++){final int step=i;runOnMainSync(()->{int action=step==0?MotionEvent.ACTION_DOWN:step==3?MotionEvent.ACTION_UP:MotionEvent.ACTION_MOVE;float f=step/3f;MotionEvent event=MotionEvent.obtain(down,down+step*12,action,from[0]+(to[0]-from[0])*f,from[1]+(to[1]-from[1])*f,0);activity.web.dispatchTouchEvent(event);event.recycle();});Thread.sleep(12);}
        Thread.sleep(350);
    }
    JSONArray edits()throws Exception{return state().getJSONArray("edits");}
    void runTests()throws Exception{
        Context context=getTargetContext();Bitmap original=fixture();
        // Only the dedicated emulator's test session is replaced; production files are never touched.
        File directory=new File(context.getFilesDir(),"shared-editor");directory.mkdirs();new android.util.AtomicFile(new File(directory,"session.json")).delete();
        try(OutputStream out=new FileOutputStream(new File(context.getFilesDir(),"source.png"))){MainActivity.png(original,out);}
        context.getSharedPreferences("MainActivity",0).edit().clear().putString("cuts","[[100,200],[20,100,3,200,300]]").putString("redo","[[10,340,2,20,680]]").putBoolean("crop",true).commit();
        launch(main());
        await("document.querySelector('#fit').hidden");
        // Startup can still be collapsing the restored Crop drawer and refitting
        // for 220ms + 600ms. Capture the baseline after that visual transition.
        Thread.sleep(900);
        check("true".equals(js("document.querySelector('#fit').hidden")),"Fit hidden when whole image is fitted");
        js("window.testFittedTransform=document.querySelector('#imageWrap').style.transform;document.querySelector('#stage').dispatchEvent(new WheelEvent('wheel',{deltaY:-300,clientX:180,clientY:350,bubbles:true,cancelable:true}))");
        check("false".equals(js("document.querySelector('#fit').hidden")),"Fit appears after zooming");
        check("true".equals(js("document.querySelector('#fit').closest('#stage')!==null && !document.querySelector('#notes #fit')")),"Fit belongs to editing area");
        click("#fit");
        await("document.querySelector('#imageWrap').style.transform===window.testFittedTransform");
        check("true".equals(js("document.querySelector('#fit').hidden && document.querySelector('#imageWrap').style.transform===window.testFittedTransform")),"Fit restores centered image and hides control");
        check(state().getString("mode").equals("crop"),"Native tool preference migrated");check(edits().length()==2&&state().getJSONArray("redo").length()==1,"Legacy edit and redo histories migrated");
        check("700".equals(js("document.querySelector('#canvas').height")),"Legacy cut replayed");
        check("1".equals(js("document.querySelector('#boxFills').children.length")),"Legacy box migrated to selectable fill");
        click("#redo");check("330".equals(js("document.querySelector('#canvas').width")),"Legacy redo crop works");click("#undo");flush();finishActivity();
        File file=new File(context.getCacheDir(),"snip-fixture.png");try(OutputStream out=new FileOutputStream(file)){MainActivity.png(original,out);}
        Uri uri=Uri.parse("content://com.snip.files/"+file.getName());
        Intent edit=new Intent(Intent.ACTION_EDIT).setDataAndType(uri,"image/png").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        boolean editResolved=false;
        for(android.content.pm.ResolveInfo info:context.getPackageManager().queryIntentActivities(edit,android.content.pm.PackageManager.MATCH_DEFAULT_ONLY))if(info.activityInfo.packageName.equals(context.getPackageName()))editResolved=true;
        check(editResolved,"snip resolves image Edit with intents");
        launch(new Intent(edit).setClass(context,MainActivity.class));
        check(edits().length()==0&&"800".equals(js("document.querySelector('#canvas').height")),"Cold Edit with imports a fresh image");
        check(activity.incomingUri(new Intent(Intent.ACTION_EDIT))==null,"Edit intent without an image is ignored");
        File editFile=new File(context.getCacheDir(),"snip-edit-fixture.png");Bitmap editImage=Bitmap.createBitmap(180,240,Bitmap.Config.ARGB_8888);editImage.eraseColor(0xff748770);try(OutputStream out=new FileOutputStream(editFile)){MainActivity.png(editImage,out);}
        Intent warmEdit=new Intent(Intent.ACTION_EDIT).setClass(context,MainActivity.class).setDataAndType(Uri.parse("content://com.snip.files/"+editFile.getName()),"image/png").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        js("window.confirm=()=>true");
        runOnMainSync(()->activity.onNewIntent(warmEdit));
        await("document.querySelector('#canvas').width===180 && document.querySelector('#canvas').height===240");
        check(edits().length()==0,"Warm Edit with opens the new image without stale edits");
        String editPixel=js("Array.from(document.querySelector('#canvas').getContext('2d').getImageData(0,0,1,1).data)");
        check("[116,135,112,255]".equals(editPixel),"Edit with preserves exact imported pixels: "+editPixel);
        check(BitmapFactory.decodeFile(editFile.getPath()).getWidth()==180,"Edit with leaves the original untouched");
        flush();finishActivity();
        launch(new Intent(Intent.ACTION_SEND).setClass(context,MainActivity.class).setType("image/png").putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        check(edits().length()==0,"Share import starts fresh editing session");check("800".equals(js("document.querySelector('#canvas').height")),"Full shared image imported");
        check(context.checkSelfPermission("android.permission.INTERNET")==android.content.pm.PackageManager.PERMISSION_DENIED,"APK has no Internet permission");
        check(activity.localResource(Uri.parse("https://example.com/a")).getStatusCode()==403,"External network blocked");check(activity.localResource(Uri.parse(MainActivity.ORIGIN+"/data/../session.json")).getStatusCode()==403,"Private session cannot be loaded as a web resource");
        check(activity.localResource(Uri.parse(MainActivity.ORIGIN+"/assets/editor/app.mjs")).getStatusCode()==200,"Bundled JavaScript available offline");
        drag(position(30,380),position(30,420),false);
        click("#apply");check(Math.abs(edits().getJSONArray(0).getInt(0)-344)<=1&&Math.abs(edits().getJSONArray(0).getInt(1)-496)<=1,"Horizontal interior drag moves both boundaries without resizing: "+edits().toString());check("648".equals(js("document.querySelector('#canvas').height")),"Horizontal cut applied");click("#undo");click("[data-dir='vertical']");drag(position(170,150),position(195,150),false);click("#apply");check(edits().getJSONArray(0).getInt(0)==180&&edits().getJSONArray(0).getInt(1)==248,"Vertical interior drag moves both boundaries without resizing");check("292".equals(js("document.querySelector('#canvas').width")),"Vertical cut applied");click("#undo");
        click("[data-mode='crop']");check("true".equals(js("document.querySelector('#toolDrawer').classList.contains('is-open')")),"Crop options drawer opens");drag(position(180,400),position(200,440),false);click("#apply");check(edits().getJSONArray(0).getInt(0)==74&&edits().getJSONArray(0).getInt(3)==200,"Crop interior drag moves both axes without resizing");check("252".equals(js("document.querySelector('#canvas').width"))&&"480".equals(js("document.querySelector('#canvas').height")),"Rectangle crop applied");click("#undo");
        click("[data-mode='redact']");check("true".equals(js("document.querySelector('#apply').hidden")),"Redaction automatically applies");
        drag(position(50,160),position(250,320),false);check(edits().length()==1&&edits().getJSONArray(0).getInt(2)==3,"Touch draws and selects redaction");
        click("[data-color='#2563eb']");check(edits().getJSONArray(1).getInt(5)==0xff2563eb,"Swatch changes selected box to opaque blue");
        JSONArray box=edits().getJSONArray(edits().length()-1);int left=box.getInt(0),right=box.getInt(1),top=box.getInt(3),bottom=box.getInt(4);
        drag(position((left+right)/2f,(top+bottom)/2f),position((left+right)/2f+20,(top+bottom)/2f+40),false);
        box=edits().getJSONArray(edits().length()-1);check(Math.abs(box.getInt(0)-left-20)<=1&&Math.abs(box.getInt(3)-top-40)<=1,"Selected box moves with touch delta");right=box.getInt(1);bottom=box.getInt(4);
        float[] grab=position(right,bottom),end=position(right+20,bottom+30);grab[0]+=4;grab[1]+=4;end[0]+=4;end[1]+=4;drag(grab,end,false);
        box=edits().getJSONArray(edits().length()-1);check(Math.abs(box.getInt(1)-right-20)<=1&&Math.abs(box.getInt(4)-bottom-30)<=1,"Off-center corner resizes without jumping");
        check(box.getInt(5)==0xff2563eb,"Color survives resize");click("[data-color='#facc15']");box=edits().getJSONArray(edits().length()-1);check(box.getInt(5)==0xfffacc15,"Recolor after resize stays opaque");
        check("true".equals(js("document.querySelector('[data-texture=\"0\"]').getAttribute('aria-pressed')==='true'")),"Solid is the default redaction style");
        for(int texture:new int[]{5,4,6}) {
            click("[data-texture='"+texture+"']");
            check(edits().getJSONArray(edits().length()-1).getInt(7)==texture,"Marker style remains editable");
        }
        click("[data-texture='0']");
        check("true".equals(js("!document.querySelector('[data-cut-style=\"3\"]')")),"Stitch is no longer offered");
        click("[data-mode='resize']");click("[data-resize-percent='50']");await("document.querySelector('#apply').disabled===false");
        await("Number(document.querySelector('#resizePreview').dataset.bytes)>0");
        check("true".equals(js("!document.querySelector('#resizeActual')")),"Resize shows only Current and After resize");
        js("window.testResizeWorkerResult=null;var rw=new Worker('./editor/resize-worker.mjs',{type:'module'});rw.onmessage=e=>{window.testResizeWorkerResult=e.data;rw.terminate()};rw.onerror=e=>{window.testResizeWorkerResult={error:'worker loading failed'};rw.terminate()};rw.postMessage({id:1,width:4,height:4,frame:{width:8,height:8,data:new Uint8ClampedArray(256).fill(255),boxes:[{x:2,y:2,w:4,h:4,id:1,color:'#102030',texture:6}]}})");
        await("window.testResizeWorkerResult!==null");
        check("true".equals(js("window.testResizeWorkerResult.bytes>0 && !window.testResizeWorkerResult.error")),"Offline background worker encodes redacted PNG: "+js("JSON.stringify(window.testResizeWorkerResult)"));
        check("180 × 400 px".equals((String)new JSONTokener(js("document.querySelector('#resizeDimensions').textContent")).nextValue()),"Resize previews proportional dimensions");
        check("\"1\"".equals(js("document.querySelector('#resizeScale').min")),"Resize never reaches zero");
        click("#apply");check("180".equals(js("document.querySelector('#canvas').width")),"Resize applies on Android");
        click("#undo");check("360".equals(js("document.querySelector('#canvas').width")),"Resize undo restores Android image");click("[data-mode='redact']");
        click("[data-mode='cut']");click("[data-dir='horizontal']");
        for(int style=1;style<=2;style++){
            click("[data-cut-style='"+style+"']");click("#apply");await("document.querySelector('.app').inert===false");
            check(edits().getJSONArray(edits().length()-1).getInt(2)==7,"Decorative cut records its join style");
            check(Integer.parseInt(js("document.querySelector('#canvas').height"))<800,"Styled cut removes strip");
            click("#undo");check("800".equals(js("document.querySelector('#canvas').height")),"Styled cut undo restores image");
        }
        click("[data-cut-style='0']");click("[data-mode='redact']");
        int n=edits().length();drag(position(10,500),position(60,600),true);check(edits().length()==n,"Canceled gesture does not edit");
        // Reselect by a tap before deleting.
        drag(position((box.getInt(0)+box.getInt(1))/2f,(box.getInt(3)+box.getInt(4))/2f),position((box.getInt(0)+box.getInt(1))/2f,(box.getInt(3)+box.getInt(4))/2f),false);
        click("#deleteBox");check("0".equals(js("document.querySelector('#boxFills').children.length")),"Trash removes box");click("#undo");check("1".equals(js("document.querySelector('#boxFills').children.length")),"Undo restores box");click("#redo");click("#undo");
        screenshot("shared-android-redact");
        // Export through the real encoder/bridge into the destination returned by the save dialog.
        ContentValues saveValues=new ContentValues();saveValues.put(MediaStore.Images.Media.DISPLAY_NAME,"snip-test-destination.png");saveValues.put(MediaStore.Images.Media.MIME_TYPE,"image/png");
        Uri saved=context.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,saveValues);check(saved!=null,"Test save destination available");
        IntentFilter saveFilter=new IntentFilter(Intent.ACTION_CREATE_DOCUMENT);saveFilter.addCategory(Intent.CATEGORY_OPENABLE);saveFilter.addDataType("image/png");
        ActivityMonitor saveMonitor=addMonitor(saveFilter,new ActivityResult(Activity.RESULT_OK,new Intent().setData(saved)),true);
        click("#export");screenshot("shared-android-export");click("#save");await("document.querySelector('#toast').textContent.includes('PNG saved')");flush();
        check(saveMonitor.getHits()==1,"System save dialog requested");removeMonitor(saveMonitor);
        Bitmap decoded;try(InputStream in=context.getContentResolver().openInputStream(saved)){decoded=BitmapFactory.decodeStream(in);}
        check(decoded.getWidth()==360&&decoded.getHeight()==800,"Export dimensions exact");
        for(int y=0;y<800;y++)for(int x=0;x<360;x++){int expected=x>=box.getInt(0)&&x<box.getInt(1)&&y>=box.getInt(3)&&y<box.getInt(4)?0xfffacc15:original.getPixel(x,y);check(decoded.getPixel(x,y)==expected,"Exact source/opaque-mask PNG pixel "+x+","+y);}
        try(InputStream in=context.getContentResolver().openInputStream(uri)){check(in.read()==137,"Native share provider supplies PNG");}
        ActivityMonitor shareMonitor=addMonitor(new IntentFilter(Intent.ACTION_CHOOSER),new ActivityResult(Activity.RESULT_CANCELED,null),true);
        click("#export");click("#share");for(int i=0;i<100&&shareMonitor.getHits()==0;i++)Thread.sleep(50);check(shareMonitor.getHits()==1,"Native Android share chooser launched");removeMonitor(shareMonitor);await("document.querySelector('#open').disabled===false");
        IntentFilter pickerFilter=new IntentFilter(Intent.ACTION_OPEN_DOCUMENT);pickerFilter.addAction(MediaStore.ACTION_PICK_IMAGES);pickerFilter.addCategory(Intent.CATEGORY_OPENABLE);pickerFilter.addDataType("image/*");
        ActivityMonitor pickerMonitor=addMonitor(pickerFilter,new ActivityResult(Activity.RESULT_CANCELED,null),true);
        click("#open");if("true".equals(js("document.querySelector('#replaceImage').open")))click("#replaceContinue");for(int i=0;i<100&&pickerMonitor.getHits()==0;i++)Thread.sleep(50);check(pickerMonitor.getHits()==1,"Open Image launches the native photo picker or image-only fallback");removeMonitor(pickerMonitor);await("document.querySelector('#open').disabled===false");check(edits().length()==n,"Canceling picker preserves current editing history");
        Bitmap icon=Bitmap.createBitmap(256,256,Bitmap.Config.ARGB_8888);runOnMainSync(()->{android.graphics.drawable.Drawable drawable=activity.getDrawable(com.snip.R.drawable.ic_launcher);drawable.setBounds(0,0,256,256);drawable.draw(new Canvas(icon));});
        int yellow=0,ink=0;
        for(int iy=0;iy<256;iy++)for(int ix=0;ix<256;ix++){if(icon.getPixel(ix,iy)==0xffe9f056)yellow++;if(icon.getPixel(ix,iy)==0xff303222)ink++;}
        check(yellow>45000,"Launcher icon uses Bright Wasabi background");
        check(ink>1000,"Launcher icon contains the dark wordmark");
        check(Color.alpha(icon.getPixel(0,0))==0,"Launcher icon retains rounded transparent corners");
        check(icon.getPixel(90,80)==0xffe9f056,"Launcher background remains clear above the wordmark");
        await("document.querySelector('#emptyIcon').complete && document.querySelector('#emptyIcon').naturalWidth>0");
        check("true".equals(js("document.querySelector('header #emptyIcon')===null")),"Editing header keeps wordmark only");
        check(activity.getApplicationInfo().loadLabel(context.getPackageManager()).toString().equals("snip"),"Android launcher label rebranded");
        check("true".equals(js("document.fonts.check(\"500 19px Fraunces\",\"snip\") && getComputedStyle(document.querySelector('#brand')).fontFamily.includes('Fraunces')")),"Selected Editorial wordmark bundled");
        click("[data-mode='cut']");click("[data-dir='horizontal']");
        flickHandle("#selection .handle:not(.last)",180,24);await("document.querySelector('#selection').style.top==='0%'");check(true,"Horizontal cut flick snaps to top edge");
        click("[data-dir='vertical']");flickHandle("#selection .handle.last",350,400);await("document.querySelector('#selection').style.width==='100%'");check(true,"Vertical cut flick snaps to right edge");
        click("[data-mode='crop']");flickHandle("#selection .handle:not(.last)",180,24);await("document.querySelector('#selection').style.top==='0%'");check(true,"Crop flick snaps to top edge");
        click("#settingsOpen");click("[data-palette='persimmon']");click("[data-appearance='light']");
        settingsLinks();
        await("document.documentElement.dataset.theme==='light'");Thread.sleep(150);
        check("true".equals(js("decodeURIComponent(document.querySelector('#emptyIcon').src).includes('#e9f056')")),"Bright Wasabi icon stays fixed in light theme");
        check(((android.graphics.drawable.ColorDrawable)activity.root.getBackground()).getColor()==0xfffaf7f2,"Light appearance updates Android system bar");
        click("[data-appearance='dark']");check("\"dark\"".equals(js("document.documentElement.dataset.theme")),"Toolbar switches to dark");
        check("true".equals(js("decodeURIComponent(document.querySelector('#emptyIcon').src).includes('#e9f056')")),"Bright Wasabi icon stays fixed in dark theme");
        check(activity.getPreferences(0).getString("appearance","").equals("dark"),"Dark appearance stored independently of image");
        check(((android.graphics.drawable.ColorDrawable)activity.root.getBackground()).getColor()==0xff201b19,"Dark appearance updates Android system bar");
        click("[data-appearance='light']");check("\"light\"".equals(js("document.documentElement.dataset.theme")),"Toolbar switches back to light");
        click("[data-appearance='dark']");click("#settingsClose");check(activity.getPreferences(0).edit().commit(),"Appearance disk writes flushed for process-death test");
        flush();screenshot("shared-android-crop");check(state().getJSONArray("redo").length()==1,"Redo retained across mode changes");
    }
    void settingsLinks()throws Exception{
        for(String url:new String[]{"https://business.pinterest.com/pinterest-palette/","https://tuan.fyi/"}){
            IntentFilter browserFilter=new IntentFilter(Intent.ACTION_VIEW);
            browserFilter.addCategory(Intent.CATEGORY_BROWSABLE);browserFilter.addDataScheme("https");
            Uri destination=Uri.parse(url);browserFilter.addDataAuthority(destination.getHost(),null);
            browserFilter.addDataPath(destination.getPath(),PatternMatcher.PATTERN_LITERAL);
            ActivityMonitor browserMonitor=addMonitor(browserFilter,new ActivityResult(Activity.RESULT_CANCELED,null),true);
            try{
                String selector="a[href='"+url+"']";
                boolean about=url.equals("https://tuan.fyi/");
                if(about){click("#settingsClose");click("#aboutOpen");}
                js("document.querySelector("+JSONObject.quote(selector)+").scrollIntoView({block:'center',behavior:'instant'})");
                JSONObject link=object("(()=>{const r=document.querySelector("+JSONObject.quote(selector)+").getBoundingClientRect();return {x:(r.left+r.width/2)*devicePixelRatio,y:(r.top+r.height/2)*devicePixelRatio}})()");
                float[] point={(float)link.getDouble("x"),(float)link.getDouble("y")};drag(point,point,false);
                for(int i=0;i<100&&browserMonitor.getHits()==0;i++)Thread.sleep(50);
                check(browserMonitor.getHits()==1,"Settings link launches external browser: "+url);
                check(MainActivity.HOME.equals(new JSONTokener(js("location.href")).nextValue()),"Settings link preserves editor page");
                if(about){click("#aboutClose");click("#settingsOpen");}
            }finally{removeMonitor(browserMonitor);}
        }
    }
    void coldRestore()throws Exception{launch(main());check("\"persimmon\"".equals(js("document.documentElement.dataset.palette")),"Saved palette restored at startup");check(activity.startupCanvas(true)==0xff201b19,"Native startup background resolves saved palette");check("\"dark\"".equals(js("document.documentElement.dataset.theme")),"Dark appearance restored after process death");check(((android.graphics.drawable.ColorDrawable)activity.root.getBackground()).getColor()==0xff201b19,"Restored appearance matches Android system bar");check(state().getString("mode").equals("crop"),"Mode restored after process death");check(state().getJSONArray("redo").length()==1,"Redo persisted after process death");check("1".equals(js("document.querySelector('#boxFills').children.length")),"Editable box restored");click("#redo");check("0".equals(js("document.querySelector('#boxFills').children.length")),"Restored redo deletes box");click("#undo");flush();}
}
