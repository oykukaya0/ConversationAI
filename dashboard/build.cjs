const fs = require("node:fs"),
  icons = require("lucide");
const out = "../conversation/";
const list =
  "LayoutDashboard MessagesSquare Download CalendarDays Search ChevronDown ChevronRight Clock3 CircleCheck Star ListFilter X Phone Mail MessageCircle CircleHelp Inbox RotateCcw ExternalLink ChevronLeft Check AudioLines Github ChartNoAxesColumn".split(
    " ",
  );
const sprite = list.map((id) => {
  const parts = icons[id][2].map(
    ([tag, attrs]) =>
      "<" +
      tag +
      " " +
      Object.entries(attrs)
        .map(([k, v]) => k + '="' + v + '"')
        .join(" ") +
      "/>",
  );
  return (
    '<symbol id="' +
    id +
    '" viewBox="0 0 24 24">' +
    parts.join("") +
    "</symbol>"
  );
});
fs.writeFileSync(
  out + "icons.svg",
  '<svg xmlns="http://www.w3.org/2000/svg">' + sprite.join("") + "</svg>",
);
for (const subset of ["latin", "latin-ext"])
  fs.copyFileSync(
    "node_modules/@fontsource-variable/inter/files/inter-" +
      subset +
      "-wght-normal.woff2",
    out + subset + ".woff2",
  );
for (const [name, path] of [
  ["inter", "@fontsource-variable/inter/LICENSE"],
  ["lucide", "lucide/LICENSE"],
])
  fs.copyFileSync("node_modules/" + path, out + name + "-license.txt");
async function bundle() {
  const linker = (await import("@angular/compiler-cli/linker/babel")).default;
  const plugins = [
    {
      name: "angular-linker",
      setup(build) {
        build.onLoad({ filter: /@angular[\\/].*\.mjs$/ }, ({ path }) => ({
          contents: require("@babel/core").transformFileSync(path, {
            plugins: [linker],
            babelrc: false,
            configFile: false,
            compact: true,
          }).code,
        }));
      },
    },
  ];
  await require("esbuild").build({
    plugins,
    entryPoints: [".compiled/main.js"],
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    define: { ngDevMode: "false" },
    outfile: out + "app.js",
    legalComments: "eof",
  });
}
bundle().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
