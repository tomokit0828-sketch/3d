using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;

/// Humanoid アバターに C-26A を持たせ、構え・3連射・リロードを再生する。
/// 外部からは Fire() と Reload() を呼ぶ。アバターの正面(+Z)に向けて構える。
[DefaultExecutionOrder(1000)]
[RequireComponent(typeof(Animator))]
public class C26AShooter : MonoBehaviour
{
    public GameObject weaponPrefab;      // C26A_Weapon.fbx
    public AnimationClip aimIdle;        // Humanoid: 構え(ループ)
    public AnimationClip fireBurst;      // Humanoid: 3連射
    public AnimationClip reload;         // Humanoid: 弾倉交換
    public AnimationClip weaponFire;     // Generic : 銃の内部機構と発射炎
    public AnimationClip weaponReload;   // Generic : カバー・弾倉・レバーと左手の位置
    public Material weaponMaterial;      // 金属度・滑らかさ込みの外装マテリアル(任意)
    [Tooltip("自動で撃ち続ける間隔(秒)。0 で無効")] public float autoFireInterval = 0f;
    [Tooltip("マウス左クリックで撃ち、R キーでリロードする(旧 Input Manager が有効な場合のみ)")] public bool useInput = true;
    [Tooltip("この回数撃つと自動でリロードする。0 で無効")] public int burstsPerMagazine = 4;
    [Tooltip("銃の大きさの補正。1 = 前腕の長さから自動で決めた大きさ")] public float weaponScale = 1f;

    // 作成時のリグでの前腕の長さと、銃のソケット→手首のずれ(m: 右, 上, 前)
    const float RefForearm = 0.25f;
    static readonly Vector3 RightWrist = new Vector3(0.026f, -0.012f, -0.070f);
    static readonly Vector3 LeftWrist = new Vector3(-0.040f, -0.040f, -0.055f);

    Animator body;
    PlayableGraph bodyGraph, gunGraph;
    AnimationMixerPlayable mixer;
    AnimationClipPlayable[] bodyActions = new AnimationClipPlayable[2], gunActions = new AnimationClipPlayable[2];
    AnimationPlayableOutput gunOutput;
    int action = -1, bursts;             // 0 = 射撃, 1 = リロード
    Transform holder, leftSocket;
    float fit = 1f, time, autoTimer;

    public bool IsFiring => action == 0;
    public bool IsReloading => action == 1;
    public Transform Muzzle { get; private set; }

    void OnEnable()
    {
        body = GetComponent<Animator>();
        if (!body.isHuman) { Fail("Rig の Animation Type を Humanoid にしてください。"); return; }
        if (!weaponPrefab || !aimIdle || !fireBurst || !reload) { Fail("weaponPrefab / aimIdle / fireBurst / reload を設定してください。"); return; }
        body.applyRootMotion = false;

        bodyGraph = PlayableGraph.Create("C26A Body");
        var output = AnimationPlayableOutput.Create(bodyGraph, "Body", body);
        mixer = AnimationMixerPlayable.Create(bodyGraph, 3);
        bodyGraph.Connect(AnimationClipPlayable.Create(bodyGraph, aimIdle), 0, mixer, 0);
        for (int i = 0; i < 2; i++)
        {
            bodyActions[i] = AnimationClipPlayable.Create(bodyGraph, BodyClip(i));
            bodyGraph.Connect(bodyActions[i], 0, mixer, i + 1);
        }
        mixer.SetInputWeight(0, 1f);
        output.SetSourcePlayable(mixer);
        bodyGraph.Play();
    }

    void Fail(string message) { Debug.LogError("C26AShooter: " + message, this); enabled = false; }

    void OnDisable()
    {
        if (bodyGraph.IsValid()) bodyGraph.Destroy();
        if (gunGraph.IsValid()) gunGraph.Destroy();
        if (holder) Destroy(holder.gameObject);
        holder = null; action = -1; bursts = 0;
    }

    AnimationClip BodyClip(int i) => i == 0 ? fireBurst : reload;
    AnimationClip GunClip(int i) => i == 0 ? weaponFire : weaponReload;

    public void Fire()
    {
        if (!holder || action >= 0) return;
        if (burstsPerMagazine > 0 && bursts >= burstsPerMagazine) { Reload(); return; }
        bursts++;
        Play(0);
    }

    public void Reload()
    {
        if (!holder || action >= 0) return;
        bursts = 0;
        Play(1);
    }

    void Play(int i)
    {
        action = i; time = 0f;
        // SetTime を 2 回呼ぶと、前回の時刻との差が残らない
        bodyActions[i].SetTime(0); bodyActions[i].SetTime(0);
        if (!gunGraph.IsValid() || !gunActions[i].IsValid()) return;
        gunActions[i].SetTime(0); gunActions[i].SetTime(0);
        gunOutput.SetSourcePlayable(gunActions[i]);
        gunGraph.Play();
    }

    void Update()
    {
#if ENABLE_LEGACY_INPUT_MANAGER
        if (useInput && Input.GetMouseButtonDown(0)) Fire();
        if (useInput && Input.GetKeyDown(KeyCode.R)) Reload();
#endif
        if (autoFireInterval > 0f && action < 0 && (autoTimer += Time.deltaTime) >= autoFireInterval) { autoTimer = 0f; Fire(); }
        if (action < 0) return;
        time += Time.deltaTime;
        float length = BodyClip(action).length, w = Mathf.Clamp01((length - time) / 0.12f);
        mixer.SetInputWeight(0, 1f - w);
        mixer.SetInputWeight(action + 1, w);
        if (gunGraph.IsValid() && gunGraph.IsPlaying() && time >= GunClip(action).length)
        {
            gunActions[action].SetTime(0); gunActions[action].SetTime(0);
            gunGraph.Evaluate(0f);          // 薬室とカバーが閉じた最初の姿勢に戻す
            gunGraph.Stop();
        }
        if (time >= length) action = -1;
    }

    void LateUpdate()
    {
        if (!holder) Equip();               // 構えの姿勢が一度反映された後に装着する
        if (!holder) return;
        Quaternion aim = AimRotation();
        SolveLeftArm(leftSocket.position + aim * (LeftWrist * fit));
    }

    // ソケットの位置だけから向きを求めるので、FBX の軸変換に影響されない
    Quaternion AimRotation()
    {
        Vector3 f = Muzzle.position - stock.position;
        return Quaternion.LookRotation(f, top.position - stock.position);
    }
    Transform stock, top;

    void Equip()
    {
        Transform hand = body.GetBoneTransform(HumanBodyBones.RightHand), fore = body.GetBoneTransform(HumanBodyBones.RightLowerArm);
        fit = Vector3.Distance(hand.position, fore.position) / RefForearm;
        holder = new GameObject("C26A Holder").transform;
        GameObject gun = Instantiate(weaponPrefab, holder);
        holder.localScale = Vector3.one * (fit * weaponScale);
        Muzzle = Find(gun.transform, "Socket_Muzzle"); stock = Find(gun.transform, "Socket_Stock"); top = Find(gun.transform, "Socket_Top");
        leftSocket = Find(gun.transform, "Socket_LeftHand");
        Transform grip = Find(gun.transform, "Socket_RightHand");
        if (!Muzzle || !stock || !top || !leftSocket || !grip) { Destroy(holder.gameObject); holder = null; Fail("銃のソケットが見つかりません。C26A_Weapon.fbx を指定してください。"); return; }

        Quaternion want = Quaternion.LookRotation(transform.forward, transform.up);
        holder.rotation = want * Quaternion.Inverse(AimRotation());
        holder.position += hand.position - want * (RightWrist * fit) - grip.position;
        holder.SetParent(hand, true);

        if (weaponMaterial)
            foreach (Renderer r in gun.GetComponentsInChildren<Renderer>(true))
            {
                Material[] ms = r.sharedMaterials;
                for (int i = 0; i < ms.Length; i++) if (ms[i] && ms[i].mainTexture && ms[i].mainTexture == weaponMaterial.mainTexture) ms[i] = weaponMaterial;
                r.sharedMaterials = ms;
            }

        if (!weaponFire && !weaponReload) return;
        Animator a = gun.GetComponent<Animator>();
        if (!a) a = gun.AddComponent<Animator>();
        a.applyRootMotion = false;
        gunGraph = PlayableGraph.Create("C26A Weapon");
        gunOutput = AnimationPlayableOutput.Create(gunGraph, "Weapon", a);
        for (int i = 0; i < 2; i++) if (GunClip(i)) gunActions[i] = AnimationClipPlayable.Create(gunGraph, GunClip(i));
    }

    static Transform Find(Transform root, string name)
    {
        foreach (Transform t in root.GetComponentsInChildren<Transform>(true)) if (t.name == name) return t;
        return null;
    }

    // リロード中は Socket_LeftHand 自体が動くので、同じ計算で弾倉やレバーに手が合う。
    // 体格差があっても左手が銃から離れないようにする 2 ボーン IK(手首の向きは維持)
    void SolveLeftArm(Vector3 target)
    {
        Transform up = body.GetBoneTransform(HumanBodyBones.LeftUpperArm), lo = body.GetBoneTransform(HumanBodyBones.LeftLowerArm), hand = body.GetBoneTransform(HumanBodyBones.LeftHand);
        Quaternion keep = hand.rotation;
        Vector3 a = up.position, to = target - a;
        float l1 = Vector3.Distance(a, lo.position), l2 = Vector3.Distance(lo.position, hand.position);
        float d = Mathf.Clamp(to.magnitude, Mathf.Abs(l1 - l2) + 1e-4f, (l1 + l2) * 0.999f);
        Vector3 n = to.normalized, pole = Vector3.ProjectOnPlane(lo.position - a, n).normalized;
        float x = (l1 * l1 - l2 * l2 + d * d) / (2f * d), h = Mathf.Sqrt(Mathf.Max(0f, l1 * l1 - x * x));
        up.rotation = Quaternion.FromToRotation(lo.position - a, n * x + pole * h) * up.rotation;
        lo.rotation = Quaternion.FromToRotation(hand.position - lo.position, a + n * d - lo.position) * lo.rotation;
        hand.rotation = keep;
    }
}
