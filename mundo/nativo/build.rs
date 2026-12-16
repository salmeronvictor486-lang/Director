fn main() {
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("assets/icon.ico")
            .set("ProductName", "Mundo")
            .set("FileDescription", "Mundo · explorador de archivos");
        res.compile().expect("no se pudo incrustar el icono");
    }
}
