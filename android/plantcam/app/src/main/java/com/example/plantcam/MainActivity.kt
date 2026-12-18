package com.example.plantcam
import android.view.Surface
import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Environment
import android.util.Size
import android.view.WindowManager
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import fi.iki.elonen.NanoHTTPD
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.File
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// 改成電腦在手機熱點下的 IPv4（例如 192.168.43.100），port 5001 是 Flask 預設埠
private const val SERVER = "http://10.144.157.165:5001"

class MainActivity : AppCompatActivity() {

    private val uploadExecutor = Executors.newSingleThreadExecutor()
    private val http = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    private lateinit var imageCapture: ImageCapture
    private lateinit var statusView: TextView
    private var server: CamServer? = null

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) startCamera() else statusView.text = "需要相機權限"
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(R.layout.activity_main)
        statusView = findViewById(R.id.status)

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            == PackageManager.PERMISSION_GRANTED) {
            startCamera()
        } else {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun startCamera() {
        val previewView = findViewById<PreviewView>(R.id.previewView)
        val providerFuture = ProcessCameraProvider.getInstance(this)
        providerFuture.addListener({
            val provider = providerFuture.get()
            val preview = Preview.Builder().build()
                .also { it.setSurfaceProvider(previewView.surfaceProvider) }
            // 約 1200 萬像素（4000x3000），避免超過後端辨識的 1600 萬像素上限
            imageCapture = ImageCapture.Builder()
                .setTargetResolution(Size(3000, 4000))
                .setTargetRotation(Surface.ROTATION_90)
                .build()

            provider.unbindAll()
            provider.bindToLifecycle(
                this, CameraSelector.DEFAULT_BACK_CAMERA, preview, imageCapture)

            if (server == null) {
                server = CamServer(8080) { plant, cb -> takePhoto(plant, cb) }
                server!!.start()
            }
            statusView.text = "Server ready on port 8080"
        }, ContextCompat.getMainExecutor(this))
    }

    private fun takePhoto(plant: String, callback: (String) -> Unit) {
        val time = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val dir = File(getExternalFilesDir(Environment.DIRECTORY_PICTURES), "plant_$plant")
            .also { it.mkdirs() }
        val file = File(dir, "plant_${plant}_$time.jpg")

        imageCapture.takePicture(
            ImageCapture.OutputFileOptions.Builder(file).build(),
            ContextCompat.getMainExecutor(this),
            object : ImageCapture.OnImageSavedCallback {
                override fun onImageSaved(r: ImageCapture.OutputFileResults) {
                    statusView.text = "saved plant_$plant/${file.name}"
                    // 存檔成功就先回 ESP32，上傳在背景進行（ESP32 逾時不用改）
                    callback("OK plant_$plant/${file.name}")
                    uploadPhoto(plant, file)
                }
                override fun onError(e: ImageCaptureException) {
                    statusView.text = "capture failed: ${e.message}"
                    callback("FAIL ${e.message}")
                }
            })
    }

    private fun uploadPhoto(plant: String, file: File) {
        uploadExecutor.execute {
            val msg = try {
                val body = MultipartBody.Builder().setType(MultipartBody.FORM)
                    .addFormDataPart("photo", file.name,
                        file.asRequestBody("image/jpeg".toMediaType()))
                    .build()
                val req = Request.Builder()
                    .url("$SERVER/api/v1/upload/$plant").post(body).build()
                http.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) "uploaded plant_$plant/${file.name}"
                    else "upload failed ${resp.code}: ${resp.body?.string()?.take(120)}"
                }
            } catch (e: IOException) {
                "upload error: ${e.message}"
            }
            runOnUiThread { statusView.text = msg }
        }
    }

    override fun onDestroy() {
        uploadExecutor.shutdown()
        server?.stop()
        super.onDestroy()
    }
}

class CamServer(
    port: Int,
    private val capture: (String, (String) -> Unit) -> Unit
) : NanoHTTPD(port) {

    override fun serve(session: IHTTPSession): Response {
        if (session.uri == "/capture") {
            // 只留英數、底線、連字號，避免 ../ 之類的路徑注入
            val plant = (session.parameters["plant"]?.firstOrNull() ?: "unknown")
                .filter { it.isLetterOrDigit() || it == '_' || it == '-' }
                .ifEmpty { "unknown" }

            val latch = CountDownLatch(1)
            var result = "FAIL timeout"
            capture(plant) { result = it; latch.countDown() }
            latch.await(12, TimeUnit.SECONDS)
            return newFixedLengthResponse(result)
        }
        return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "404")
    }
}