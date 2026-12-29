using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;

/// FBX を入れるだけで Rig とクリップを設定し、メニューから装備できるようにする。
public class C26AImporter : AssetPostprocessor
{
    const string Motions = "C26A_Avatar_Motions", Weapon = "C26A_Weapon";
    string FileName => Path.GetFileNameWithoutExtension(assetPath);

    void OnPreprocessModel()
    {
        var m = (ModelImporter)assetImporter;
        if (FileName == Motions)
        {
            m.animationType = ModelImporterAnimationType.Human;
#if UNITY_2019_3_OR_NEWER
            m.avatarSetup = ModelImporterAvatarSetup.CreateFromThisModel;
#endif
        }
        else if (FileName == Weapon) m.animationType = ModelImporterAnimationType.Generic;
    }

    void OnPreprocessAnimation()
    {
        if (FileName != Motions && FileName != Weapon) return;
        var m = (ModelImporter)assetImporter;
        ModelImporterClipAnimation[] clips = m.defaultClipAnimations;
        if (FileName == Weapon)
        {
            // 1 本のタイムライン(60fps)を射撃とリロードに分ける
            if (clips.Length == 0) return;
            string take = clips[0].takeName;
            m.clipAnimations = new[]
            {
                new ModelImporterClipAnimation { name = "Weapon_Fire", takeName = take, firstFrame = 0, lastFrame = 20 },
                new ModelImporterClipAnimation { name = "Weapon_Reload", takeName = take, firstFrame = 30, lastFrame = 196 },
            };
            return;
        }
        foreach (ModelImporterClipAnimation c in clips)
        {
            c.name = c.name.Split('|').Last();
            c.loopTime = c.name == "Aim_Idle";
            c.lockRootRotation = c.lockRootHeightY = c.lockRootPositionXZ = true;
            c.keepOriginalOrientation = c.keepOriginalPositionY = c.keepOriginalPositionXZ = true;
        }
        m.clipAnimations = clips;
    }

    [MenuItem("Tools/C-26A/選択中のアバターに装備")]
    static void Equip()
    {
        GameObject go = Selection.activeGameObject;
        Animator a = go ? go.GetComponentInChildren<Animator>() : null;
        if (!a || !a.isHuman) { EditorUtility.DisplayDialog("C-26A", "シーン上の Humanoid アバターを選択してください。", "OK"); return; }
        Setup(a.gameObject);
    }

    [MenuItem("Tools/C-26A/見本アバターをシーンに置く")]
    static void Sample()
    {
        var model = AssetDatabase.LoadAssetAtPath<GameObject>(PathOf(Motions));
        if (!model) { EditorUtility.DisplayDialog("C-26A", Motions + ".fbx が見つかりません。", "OK"); return; }
        var go = (GameObject)PrefabUtility.InstantiatePrefab(model);
        Undo.RegisterCreatedObjectUndo(go, "C-26A sample");
        Setup(go);
    }

    static void Setup(GameObject go)
    {
        var s = go.GetComponent<C26AShooter>();
        if (!s) s = Undo.AddComponent<C26AShooter>(go);
        s.weaponPrefab = AssetDatabase.LoadAssetAtPath<GameObject>(PathOf(Weapon));
        s.aimIdle = Clip(Motions, "Aim_Idle"); s.fireBurst = Clip(Motions, "Fire_Burst"); s.reload = Clip(Motions, "Reload");
        s.weaponFire = Clip(Weapon, "Weapon_Fire"); s.weaponReload = Clip(Weapon, "Weapon_Reload");
        s.weaponMaterial = MetalMaterial(s.weaponPrefab);
        s.autoFireInterval = 2f;
        EditorUtility.SetDirty(s);
        Selection.activeGameObject = go;
        if (!s.weaponPrefab || !s.aimIdle || !s.fireBurst || !s.reload || !s.weaponFire || !s.weaponReload) Debug.LogError("C-26A: FBX かクリップが見つかりません。2 つの FBX を右クリック > Reimport してください。", s);
    }

    // FBX では金属度の画像が渡らないため、付属の画像を割り当てたマテリアルを作る(Built-in / URP)
    static Material MetalMaterial(GameObject weapon)
    {
        string guid = AssetDatabase.FindAssets("C26A_MetallicSmoothness t:Texture2D").FirstOrDefault();
        if (!weapon || guid == null) return null;
        string texPath = AssetDatabase.GUIDToAssetPath(guid), matPath = Path.GetDirectoryName(texPath).Replace('\\', '/') + "/C26A_Metal.mat";
        var mat = AssetDatabase.LoadAssetAtPath<Material>(matPath);
        if (mat) return mat;
        Material src = weapon.GetComponentsInChildren<Renderer>(true).SelectMany(r => r.sharedMaterials).FirstOrDefault(m => m && m.mainTexture && m.name.StartsWith("C26A_Weathered"));
        if (!src) return null;
        var ti = AssetImporter.GetAtPath(texPath) as TextureImporter;
        if (ti && ti.sRGBTexture) { ti.sRGBTexture = false; ti.SaveAndReimport(); }
        mat = new Material(src);
        mat.SetTexture("_MetallicGlossMap", AssetDatabase.LoadAssetAtPath<Texture2D>(texPath));
        mat.EnableKeyword("_METALLICGLOSSMAP"); mat.EnableKeyword("_METALLICSPECGLOSSMAP");
        foreach (string p in new[] { "_GlossMapScale", "_Smoothness", "_Metallic" }) if (mat.HasProperty(p)) mat.SetFloat(p, 1f);
        AssetDatabase.CreateAsset(mat, matPath);
        return mat;
    }

    static string PathOf(string name) => AssetDatabase.FindAssets(name + " t:Model").Select(AssetDatabase.GUIDToAssetPath).FirstOrDefault(p => Path.GetFileNameWithoutExtension(p) == name);
    static AnimationClip Clip(string file, string name) => AssetDatabase.LoadAllAssetsAtPath(PathOf(file) ?? "").OfType<AnimationClip>().FirstOrDefault(c => c.name == name);
}
