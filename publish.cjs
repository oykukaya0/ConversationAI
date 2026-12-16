const fs=require("node:fs");
const {execFileSync}=require("node:child_process");
const crypto=require("node:crypto");
fs.mkdirSync("runtime",{recursive:true});
fs.mkdirSync("public",{recursive:true});
for(const file of ["index.html","conversation","css","images","videos","knot.svg","hotel-management.html","vision-ai.html","Oyku-Kaya-CV.pdf"]){
 if(fs.existsSync(file))fs.cpSync(file,"public/"+file,{recursive:true});
}
execFileSync("curl",["-fsSL","--retry","3","https://github.com/oykukaya0/ConversationAI/releases/download/v1.0.0/server.tar.gz","-o","server.tar.gz"]);
const digest=crypto.createHash("sha256").update(fs.readFileSync("server.tar.gz")).digest("hex");
if(digest!=="4745f8b9b666421a00476c2c6f25db7132c83c9f8511805d7db9164585e70b9b")throw Error("Unexpected release checksum");
execFileSync("tar",["-xzf","server.tar.gz","-C","runtime"]);
fs.writeFileSync("runtime/session.key",crypto.randomBytes(32).toString("base64"));
