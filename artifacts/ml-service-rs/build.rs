fn main() {
    let macos = std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos");
    let arm64 = std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("aarch64");
    assert!(macos && arm64, "CardioVision requires Apple Silicon macOS");

    println!("cargo:rerun-if-changed=objc/coreml_bridge.m");
    println!("cargo:rustc-link-arg=-mmacosx-version-min=15.0");
    for framework in ["CoreML", "Foundation"] {
        println!("cargo:rustc-link-lib=framework={framework}");
    }
    cc::Build::new()
        .file("objc/coreml_bridge.m")
        .flag("-fobjc-arc")
        .flag("-fblocks")
        .flag("-mmacosx-version-min=15.0")
        .flag("-Wno-deprecated-declarations")
        .compile("cardiovision_coreml_bridge");
}
