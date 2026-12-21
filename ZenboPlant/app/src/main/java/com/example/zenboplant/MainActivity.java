package com.example.zenboplant;

import android.app.AlertDialog;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.asus.robotframework.API.MotionControl;
import com.asus.robotframework.API.RobotCallback;
import com.asus.robotframework.API.RobotCmdState;
import com.asus.robotframework.API.RobotCommand;
import com.asus.robotframework.API.RobotErrorCode;
import com.asus.robotframework.API.VisionConfig;
import com.asus.robotframework.API.WheelLights;
import com.asus.robotframework.API.results.DetectFaceResult;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends RobotActivity {

    private static final String TAG = "ZenboPlant";

    private static final String AI_URL = "https://api.openai.com/v1/chat/completions";
    private static final String AI_API_KEY = BuildConfig.AI_API_KEY;
    private static final String AI_MODEL = "gpt-4o-mini";

    private static final long GREET_COOLDOWN_MS = 30000L;
    private static MainActivity instance;

    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private Runnable pendingReturnRunnable;

    // 座標追蹤 (x, y, heading_rad) 與固定植物定位點表
    private final Map<String, float[]> savedLocations = new HashMap<>();
    private final float[] currentPose = new float[]{0.0f, 0.0f, 0.0f};
    private final MotionControl.SpeedLevel.Body currentSpeed = MotionControl.SpeedLevel.Body.L3;

    // 導航狀態：0=無導航, 1=前往植物定位點中
    private int navStage = 0;
    private String pendingPlantName = "";
    private float[] pendingTargetPose = null;

    private long lastGreetTime = 0L;
    private String currentPlant = "";
    private String lastPlantIntroText = "";
    private String selectedLocation = "";
    private String selectedExperience = "";

    private TextView tvStatus;
    private TextView tvSelectedLocation;
    private TextView tvSelectedExp;
    private View layoutGuide;
    private View layoutRecommendRoot;
    private Button btnConfirmRecommend;

    private Button[] locButtons;
    private Button[] expButtons;
    private Button[] actionButtons;

    public MainActivity(RobotCallback robotCallback, RobotCallback.Listen robotListenCallback) {
        super(robotCallback, robotListenCallback);
    }

    public MainActivity() {
        super(robotCallback, robotListenCallback);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = this;
        WindowCompat.enableEdgeToEdge(getWindow());
        setContentView(R.layout.activity_main);

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.main), (v, insets) -> {
            Insets systemBars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            v.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom);
            return insets;
        });

        initSavedLocations();
        initViews();
    }

    // 固定植物位置 [x(m), y(m), heading_rad]
    private void initSavedLocations() {
        // X = 0.0f，純粹左右平移 (Y 軸代表向右的距離)
        savedLocations.put("龜背芋", new float[]{0.0f, -0.5f, 0.0f});
        savedLocations.put("含羞草", new float[]{0.0f, -1.0f, 0.0f});
        savedLocations.put("捕蠅草", new float[]{0.0f, -1.5f, 0.0f});
        savedLocations.put("鹿角蕨", new float[]{0.0f, -2.0f, 0.0f});
    }

    public void saveCurrentLocationAs(String plantName) {
        savedLocations.put(plantName, new float[]{currentPose[0], currentPose[1], currentPose[2]});
        tvStatus.setText("已固定「" + plantName + "」位置: ("
                + String.format(Locale.US, "%.2f", currentPose[0]) + ", "
                + String.format(Locale.US, "%.2f", currentPose[1]) + ", "
                + Math.round(Math.toDegrees(currentPose[2])) + "°)");
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (robotAPI != null) {
            VisionConfig.FaceDetectConfig config = new VisionConfig.FaceDetectConfig();
            config.enableDebugPreview = false;
            robotAPI.vision.requestDetectFace(config);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (robotAPI != null) {
            robotAPI.vision.cancelDetectFace();
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        uiHandler.removeCallbacksAndMessages(null);
        if (robotAPI != null) {
            robotAPI.vision.cancelDetectFace();
            robotAPI.motion.stopMoving();
        }
        if (instance == this) {
            instance = null;
        }
    }

    private void initViews() {
        tvStatus = findViewById(R.id.tvStatus);
        layoutGuide = findViewById(R.id.layoutGuide);
        layoutRecommendRoot = findViewById(R.id.layoutRecommendRoot);
        tvSelectedLocation = findViewById(R.id.tvSelectedLocation);
        tvSelectedExp = findViewById(R.id.tvSelectedExp);
        btnConfirmRecommend = findViewById(R.id.btnConfirmRecommend);
        btnConfirmRecommend.setEnabled(false);

        Button btnPlant1 = findViewById(R.id.btnPlant1);
        Button btnPlant2 = findViewById(R.id.btnPlant2);
        Button btnPlant3 = findViewById(R.id.btnPlant3);
        Button btnPlant4 = findViewById(R.id.btnPlant4);
        btnPlant1.setOnClickListener(v -> introducePlant("龜背芋"));
        btnPlant2.setOnClickListener(v -> introducePlant("含羞草"));
        btnPlant3.setOnClickListener(v -> introducePlant("捕蠅草"));
        btnPlant4.setOnClickListener(v -> introducePlant("鹿角蕨"));

        Button btnAskCare = findViewById(R.id.btnAskCare);
        Button btnAskFact = findViewById(R.id.btnAskFact);
        btnAskCare.setOnClickListener(v -> askFollowUp("這種植物在家裡要怎麼照顧？需要常澆水嗎？"));
        btnAskFact.setOnClickListener(v -> askFollowUp("可以告訴我一個關於這種植物的趣味冷知識嗎？"));

        Button btnQuiz = findViewById(R.id.btnQuiz);
        btnQuiz.setOnClickListener(v -> startQuiz());

        Button btnOpenRecommend = findViewById(R.id.btnOpenRecommend);
        btnOpenRecommend.setOnClickListener(v -> showRecommendPage());

        Button btnBackToGuide = findViewById(R.id.btnBackToGuide);
        btnBackToGuide.setOnClickListener(v -> showGuidePage());

        Button btnLocBright = findViewById(R.id.btnLocBright);
        Button btnLocLowLight = findViewById(R.id.btnLocLowLight);
        Button btnLocBalcony = findViewById(R.id.btnLocBalcony);
        locButtons = new Button[]{btnLocBright, btnLocLowLight, btnLocBalcony};
        btnLocBright.setOnClickListener(v -> selectLocation(btnLocBright, "窗邊或明亮處"));
        btnLocLowLight.setOnClickListener(v -> selectLocation(btnLocLowLight, "室內光線較弱處"));
        btnLocBalcony.setOnClickListener(v -> selectLocation(btnLocBalcony, "通風陽台或半戶外"));

        Button btnExpNovice = findViewById(R.id.btnExpNovice);
        Button btnExpSome = findViewById(R.id.btnExpSome);
        Button btnExpPro = findViewById(R.id.btnExpPro);
        expButtons = new Button[]{btnExpNovice, btnExpSome, btnExpPro};
        btnExpNovice.setOnClickListener(v -> selectExperience(btnExpNovice, "新手（怕養死，希望好照顧）"));
        btnExpSome.setOnClickListener(v -> selectExperience(btnExpSome, "偶爾養過（有基本澆水經驗）"));
        btnExpPro.setOnClickListener(v -> selectExperience(btnExpPro, "有經驗（想挑戰有特色的品種）"));

        btnConfirmRecommend.setOnClickListener(v -> {
            if (selectedLocation.isEmpty() || selectedExperience.isEmpty()) return;
            showGuidePage();
            requestRecommendationFromAi();
        });

        actionButtons = new Button[]{
                btnPlant1, btnPlant2, btnPlant3, btnPlant4,
                btnAskCare, btnAskFact, btnQuiz, btnOpenRecommend, btnConfirmRecommend
        };
    }

    private void normalizeHeading() {
        while (currentPose[2] > Math.PI) currentPose[2] -= (float) (2 * Math.PI);
        while (currentPose[2] < -Math.PI) currentPose[2] += (float) (2 * Math.PI);
    }

    private void scheduleReturnToGuide(long delayMs) {
        if (pendingReturnRunnable != null) {
            uiHandler.removeCallbacks(pendingReturnRunnable);
        }
        pendingReturnRunnable = () -> {
            if (isFinishing() || isDestroyed()) return;
            showGuidePage();
            setInteractionEnabled(true);
        };
        uiHandler.postDelayed(pendingReturnRunnable, delayMs);
    }

    // ================= 鏡頭迎賓與導覽 =================
    private void greetVisitor() {
        String welcomeText = "歡迎來到智慧植物園！請點選螢幕上的植物，讓我為你介紹吧！";
        tvStatus.setText(welcomeText);
        setWheelLight("00ff22");
        if (robotAPI != null) {
            robotAPI.robot.speak(welcomeText);
        }
        scheduleReturnToGuide(4000L);
    }

    private void introducePlant(String plantName) {
        currentPlant = plantName;
        setInteractionEnabled(false);

        float[] target = savedLocations.get(plantName);
        if (target != null && target.length >= 3 && robotAPI != null) {
            goToPlantLocation(plantName, target);
        } else {
            startPlantIntroduction(plantName);
        }
    }

    private void goToPlantLocation(String plantName, float[] target) {
        float dx = target[0] - currentPose[0];
        float dy = target[1] - currentPose[1];
        float dTheta = target[2] - currentPose[2];

        double heading = currentPose[2];
        float localX = (float) (dx * Math.cos(heading) + dy * Math.sin(heading));
        float localY = (float) (-dx * Math.sin(heading) + dy * Math.cos(heading));

        double dThetaDeg = Math.toDegrees(dTheta);
        while (dThetaDeg > 180) dThetaDeg -= 360;
        while (dThetaDeg < -180) dThetaDeg += 360;
        int deg = (int) Math.round(dThetaDeg);

        pendingPlantName = plantName;
        pendingTargetPose = new float[]{target[0], target[1], target[2]};
        navStage = 1;

        setWheelLight("0099ff");
        tvStatus.setText("正在前往「" + plantName + "」定位點...\n位移 ("
                + String.format(Locale.US, "%.2f", localX) + ", "
                + String.format(Locale.US, "%.2f", localY) + "), 轉角 " + deg + "°");

        int res = robotAPI.motion.moveBody(localX, localY, deg, currentSpeed);
        Log.d(TAG, "moveBody res=" + res + ", localX=" + localX + ", localY=" + localY + ", deg=" + deg);

        if (res != 0) {
            finishNavigationAndIntroduce(true);
        }
    }

    // 走完並準備生成介紹時，再更新目前位置
    private void finishNavigationAndIntroduce(boolean moveSucceeded) {
        navStage = 0;
        String targetPlant = pendingPlantName;
        float[] arrivedPose = pendingTargetPose;
        pendingPlantName = "";
        pendingTargetPose = null;

        if (moveSucceeded && arrivedPose != null && arrivedPose.length >= 3) {
            currentPose[0] = arrivedPose[0];
            currentPose[1] = arrivedPose[1];
            currentPose[2] = arrivedPose[2];
            normalizeHeading();
        }

        setWheelLight("ff0000");

        if (!targetPlant.isEmpty()) {
            tvStatus.setText("已抵達「" + targetPlant + "」定位點！準備生成介紹...");
            uiHandler.postDelayed(() -> {
                if (!isFinishing() && !isDestroyed()) {
                    startPlantIntroduction(targetPlant);
                }
            }, 800L);
        } else {
            setInteractionEnabled(true);
        }
    }

    private void startPlantIntroduction(String plantName) {
        tvStatus.setText("正在為你準備「" + plantName + "」的介紹...");
        setWheelLight("0088ff");

        String prompt = "你是植物園導覽員 Zenbo。請用繁體中文、生動口語介紹「" + plantName + "」，"
                + "必須包含具體生物細節（如葉片或器官構造、適應環境的生理或生態機制），減少空泛誇讚。"
                + "字數控制在 75 字以內，可保留自然親切的收尾，但不要使用任何星號或 Markdown 符號。";

        callAiApi(prompt);
    }

    private void askFollowUp(String question) {
        if (currentPlant.isEmpty()) {
            String msg = "請先點選右側一株植物，我才能回答你相關問題喔！";
            tvStatus.setText(msg);
            if (robotAPI != null) robotAPI.robot.speak(msg);
            return;
        }

        setInteractionEnabled(false);
        tvStatus.setText("思考問題中：" + question);
        setWheelLight("0088ff");

        String prompt = "你現在是植物園的導覽員 Zenbo，目前正在介紹「" + currentPlant + "」。"
                + "遊客問了這個問題：「" + question + "」。"
                + "請用繁體中文親切回答，字數控制在 60 字以內，不要使用 Markdown 符號。";

        callAiApi(prompt);
    }

    private void requestRecommendationFromAi() {
        setInteractionEnabled(false);
        tvStatus.setText("正在為你挑選最適合的植物與販售位置...");
        setWheelLight("0088ff");

        String prompt = "你現在是植物園親切的植栽選購顧問 Zenbo。"
                + "遊客擺放位置：「" + selectedLocation + "」，照顧經驗：「" + selectedExperience + "」。"
                + "請從龜背芋、含羞草、捕蠅草、鹿角蕨中推薦最適合的 1 種，"
                + "簡述推薦理由，並引導遊客到「出口旁植物販售區」選購與領取照顧小卡。"
                + "請用繁體中文口語回答，控制在 60 字以內，不要使用星號或 Markdown 符號。";

        callAiApi(prompt);
    }

    // ================= 呼叫 AI API =================
    private void callAiApi(String promptText) {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(AI_URL);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                conn.setRequestProperty("Authorization", "Bearer " + AI_API_KEY);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setDoOutput(true);

                JSONObject message = new JSONObject();
                message.put("role", "user");
                message.put("content", promptText);

                JSONObject requestBody = new JSONObject();
                requestBody.put("model", AI_MODEL);
                requestBody.put("messages", new JSONArray().put(message));

                try (OutputStream os = conn.getOutputStream()) {
                    os.write(requestBody.toString().getBytes(StandardCharsets.UTF_8));
                }

                int responseCode = conn.getResponseCode();
                if (responseCode == HttpURLConnection.HTTP_OK) {
                    BufferedReader reader = new BufferedReader(
                            new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
                    StringBuilder response = new StringBuilder();
                    String line;
                    while ((line = reader.readLine()) != null) {
                        response.append(line);
                    }
                    reader.close();

                    String reply = new JSONObject(response.toString())
                            .getJSONArray("choices")
                            .getJSONObject(0)
                            .getJSONObject("message")
                            .getString("content")
                            .trim();

                    if (promptText.contains("介紹「")) {
                        lastPlantIntroText = reply;
                    }

                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) return;
                        tvStatus.setText(reply);
                        setWheelLight("00ff22");
                        if (robotAPI != null) {
                            robotAPI.robot.speak(reply);
                        }
                        setInteractionEnabled(true);
                    });
                } else {
                    Log.e(TAG, "API 錯誤代碼: " + responseCode);
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) return;
                        tvStatus.setText("連線 AI 失敗，錯誤代碼：" + responseCode);
                        setWheelLight("ff0000");
                        setInteractionEnabled(true);
                    });
                }
            } catch (Exception e) {
                Log.e(TAG, "呼叫 AI 失敗: " + e.getMessage());
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    tvStatus.setText("網路發生錯誤，請檢查連線");
                    setWheelLight("ff0000");
                    setInteractionEnabled(true);
                });
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }).start();
    }

    // ================= 互動小測驗 =================
    // 較溫和的搖頭幅度（±0.18f），最後明確抬頭回正（pitch = +0.12f）
    private void playWrongAnswerHeadShake() {
        if (robotAPI == null || isFinishing() || isDestroyed()) return;

        robotAPI.motion.moveHead(0.0f, -0.14f, MotionControl.SpeedLevel.Head.L1);

        uiHandler.postDelayed(() -> {
            if (robotAPI != null && !isFinishing() && !isDestroyed()) {
                robotAPI.motion.moveHead(0.18f, -0.14f, MotionControl.SpeedLevel.Head.L1);
            }
        }, 950L);

        uiHandler.postDelayed(() -> {
            if (robotAPI != null && !isFinishing() && !isDestroyed()) {
                robotAPI.motion.moveHead(-0.18f, -0.14f, MotionControl.SpeedLevel.Head.L1);
            }
        }, 1900L);

        uiHandler.postDelayed(() -> {
            if (robotAPI != null && !isFinishing() && !isDestroyed()) {
                robotAPI.motion.moveHead(0.12f, -0.10f, MotionControl.SpeedLevel.Head.L1);
            }
        }, 2850L);

        uiHandler.postDelayed(() -> {
            if (robotAPI != null && !isFinishing() && !isDestroyed()) {
                robotAPI.motion.moveHead(0.0f, 0.12f, MotionControl.SpeedLevel.Head.L1);
            }
        }, 3800L);
    }

    private void startQuiz() {
        if (currentPlant.isEmpty()) {
            String msg = "先聽完一種植物的介紹，再來挑戰小測驗吧！";
            tvStatus.setText(msg);
            if (robotAPI != null) robotAPI.robot.speak(msg);
            return;
        }

        setInteractionEnabled(false);

        String question;
        String[] options;
        int correctIndex;

        switch (currentPlant) {
            case "龜背芋":
                question = "問題：龜背芋在室內環境中，最喜歡哪一種光照條件？";
                options = new String[]{"強烈陽光直射", "半日照或明亮散射光", "完全黑暗"};
                correctIndex = 1;
                break;
            case "含羞草":
                question = "問題：當手指輕觸含羞草葉片時，葉子合起來的主要原因是什麼？";
                options = new String[]{"葉枕細胞水分流失導致膨壓改變", "葉片感受到溫度下降想睡覺", "為了加速吸收空氣中的二氧化碳"};
                correctIndex = 0;
                break;
            case "捕蠅草":
                question = "問題：捕蠅草捕捉昆蟲消化後，主要是為了補充哪一類養分？";
                options = new String[]{"大量水分", "氮等礦物質養分", "太陽光能"};
                correctIndex = 1;
                break;
            default:
                question = "問題：鹿角蕨在自然棲地中，通常是怎麼生長的？";
                options = new String[]{"附生在樹幹或岩石表面", "完全沉在水底生長", "扎根在乾燥沙漠沙地裡"};
                correctIndex = 0;
                break;
        }

        new AlertDialog.Builder(this)
                .setTitle(question)
                .setCancelable(false)
                .setItems(options, (dialog, which) -> {
                    if (which == correctIndex) {
                        String winMsg = "答對了！你真是植物小達人！";
                        tvStatus.setText(winMsg);
                        setWheelLight("00ff22");
                        if (robotAPI != null) {
                            robotAPI.robot.speak(winMsg);
                            robotAPI.motion.moveBody(0.0f, 0.0f, (float) Math.toRadians(360), MotionControl.SpeedLevel.Body.L4);
                            robotAPI.motion.moveHead(0.0f, 0.22f, MotionControl.SpeedLevel.Head.L2);
                        }
                    } else {
                        String loseMsg = "哎呀差一點！正確答案是「" + options[correctIndex] + "」喔！";
                        tvStatus.setText(loseMsg);
                        setWheelLight("ff0000");
                        if (robotAPI != null) {
                            robotAPI.robot.speak(loseMsg);
                            playWrongAnswerHeadShake();
                        }
                    }

                    uiHandler.postDelayed(() -> {
                        if (!isFinishing() && !isDestroyed() && !lastPlantIntroText.isEmpty()) {
                            tvStatus.setText(lastPlantIntroText);
                        }
                    }, 4800L);
                    scheduleReturnToGuide(4800L);
                })
                .setNegativeButton("取消", (dialog, which) -> setInteractionEnabled(true))
                .show();
    }

    // ================= 分頁與 UI 狀態控制 =================
    private void showRecommendPage() {
        selectedLocation = "";
        selectedExperience = "";
        tvSelectedLocation.setText("擺放位置：尚未選擇");
        tvSelectedExp.setText("照顧經驗：尚未選擇");
        btnConfirmRecommend.setEnabled(false);

        highlightButtons(locButtons, null);
        highlightButtons(expButtons, null);

        layoutGuide.setVisibility(View.GONE);
        layoutRecommendRoot.setVisibility(View.VISIBLE);
    }

    private void showGuidePage() {
        layoutRecommendRoot.setVisibility(View.GONE);
        layoutGuide.setVisibility(View.VISIBLE);
    }

    private void selectLocation(Button selectedBtn, String loc) {
        selectedLocation = loc;
        tvSelectedLocation.setText("擺放位置：" + loc);
        highlightButtons(locButtons, selectedBtn);
        updateConfirmButtonState();
    }

    private void selectExperience(Button selectedBtn, String exp) {
        selectedExperience = exp;
        tvSelectedExp.setText("照顧經驗：" + exp);
        highlightButtons(expButtons, selectedBtn);
        updateConfirmButtonState();
    }

    private void highlightButtons(Button[] group, Button activeBtn) {
        if (group == null) return;
        for (Button btn : group) {
            if (btn != null) {
                btn.setBackgroundColor(btn == activeBtn ? 0xFFC8E6C9 : 0xFFF3F7F4);
            }
        }
    }

    private void updateConfirmButtonState() {
        boolean ready = !selectedLocation.isEmpty() && !selectedExperience.isEmpty();
        btnConfirmRecommend.setEnabled(ready);
        btnConfirmRecommend.setAlpha(ready ? 1.0f : 0.5f);
    }

    private void setInteractionEnabled(boolean enabled) {
        if (actionButtons == null) return;
        for (Button btn : actionButtons) {
            if (btn != null) {
                btn.setEnabled(enabled);
                btn.setAlpha(enabled ? 1.0f : 0.5f);
            }
        }
    }

    private void setWheelLight(String colorHex) {
        if (robotAPI == null) return;
        runOnUiThread(() -> {
            try {
                if (robotAPI != null && robotAPI.wheelLights != null) {
                    int colorInt = Integer.parseInt(colorHex, 16);
                    robotAPI.wheelLights.setBrightness(WheelLights.Lights.SYNC_BOTH, 0xff, 50);
                    robotAPI.wheelLights.startBreathing(WheelLights.Lights.SYNC_BOTH, 0xff, 1, 3, 10);
                    robotAPI.wheelLights.setColor(WheelLights.Lights.SYNC_BOTH, 0xff, colorInt);
                }
            } catch (Exception e) {
                Log.e(TAG, "setWheelLight 錯誤: " + e.getMessage());
            }
        });
    }

    // ================= Zenbo SDK Callback =================
    public static RobotCallback robotCallback = new RobotCallback() {
        @Override
        public void onDetectFaceResult(List<DetectFaceResult> resultList) {
            super.onDetectFaceResult(resultList);
            if (resultList != null && !resultList.isEmpty() && instance != null) {
                long now = System.currentTimeMillis();
                if (now - instance.lastGreetTime > GREET_COOLDOWN_MS) {
                    instance.lastGreetTime = now;
                    instance.runOnUiThread(() -> instance.greetVisitor());
                }
            }
        }

        @Override
        public void onResult(int cmd, int serial, RobotErrorCode err_code, Bundle result) {
            super.onResult(cmd, serial, err_code, result);
        }

        @Override
        public void onStateChange(int cmd, int serial, RobotErrorCode err_code, RobotCmdState state) {
            super.onStateChange(cmd, serial, err_code, state);
            if (instance == null || instance.robotAPI == null) return;

            if (cmd == RobotCommand.MOTION_MOVE_BODY.getValue()) {
                if (state == RobotCmdState.SUCCEED || state == RobotCmdState.FAILED) {
                    boolean ok = (state == RobotCmdState.SUCCEED);
                    instance.runOnUiThread(() -> {
                        if (instance.navStage == 1) {
                            instance.finishNavigationAndIntroduce(ok);
                        }
                    });
                }
            }
        }

        @Override
        public void initComplete() {
            super.initComplete();
        }
    };

    public static RobotCallback.Listen robotListenCallback = new RobotCallback.Listen() {
        @Override
        public void onFinishRegister() {}

        @Override
        public void onVoiceDetect(JSONObject jsonObject) {}

        @Override
        public void onSpeakComplete(String s, String s1) {}

        @Override
        public void onEventUserUtterance(JSONObject jsonObject) {}

        @Override
        public void onResult(JSONObject jsonObject) {}

        @Override
        public void onRetry(JSONObject jsonObject) {}
    };
}