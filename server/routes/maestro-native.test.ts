/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { afterEach, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { json, readBody } from "../harness/http.ts";
import { dispatchRoutes, type RouteHandler } from "./pass.ts";
import { nativeDeskConfig } from "./maestro-native.ts";
import { mountMaestro } from "./maestro-access.ts";

afterEach(() => vi.unstubAllEnvs());
it("accepts only explicit secure or local origins, without pairing material", () => {
  for (const origin of ["https://123.example.org/path", "http://example.org", "javascript:void(0)",
    "https://a.example?code=example","https://user@a.example","file:///tmp"]) {
    expect(() => nativeDeskConfig(JSON.stringify({name:"Office",spaces:[{name:"Other",origin}]}))).toThrow();
  }
  const spaces = [{name:"Office", origin:"https://office.example:9999"}, {name:"Personal",origin:"http://127.0.0.1:19760"}];
  expect(nativeDeskConfig(JSON.stringify({name:"Me",spaces})).spaces).toEqual(spaces);
  expect(() => nativeDeskConfig(JSON.stringify({name:"Me",spaces:spaces.concat(spaces)}))).toThrow();
});

it("leaves unconfigured hosts alone and refuses mixing identities", () => {
  vi.stubEnv("MAESTRO_NATIVE", undefined);
  vi.stubEnv("MAESTRO_PREVIEW", undefined);
  const routes: RouteHandler[]=[];
  expect(mountMaestro(routes,"",0)).toBeUndefined();
  expect(routes).toHaveLength(0);
  vi.stubEnv("MAESTRO_NATIVE","1");
  vi.stubEnv("MAESTRO_PREVIEW","1");
  expect(()=>mountMaestro(routes,"",0)).toThrow();
  expect(routes).toHaveLength(0);
});

it("keeps the normal router, denies restricted clients and preserves the workspace records", async () => {
  vi.stubEnv("MAESTRO_NATIVE","1");
  const dir=mkdtempSync(join(tmpdir(),"maestro-native-"));
  const file=join(dir,"bots.json");
  const saved=JSON.stringify([{id:"stable",name:"One",tasks:[{threadId:"original"}]}]);
  writeFileSync(file,saved);
  writeFileSync(join(dir,"maestro-whatsapp.sqlite"),"never open this file");
  const routes: RouteHandler[]=[];
  expect(mountMaestro(routes,dir,0)).toBeUndefined();
  const server=createServer(async (req,res)=>{
    const url=new URL(req.url!, "http://127.0.0.1");
    const ok=await dispatchRoutes(routes,{req,res,url,method:req.method!,path:url.pathname,json,readBody,
      auth:{kind:"loopback",scopes:["client"],trust:url.searchParams.has("deny")?"service":undefined}});
    if(!ok)res.writeHead(404).end();
  });
  try {
    await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
    const addr=server.address();
    if (!addr || typeof addr==="string") throw Error("No port");
    const call=(path:string)=>fetch("http://127.0.0.1:"+addr.port+"/api/"+path);
    for(const path of ["native","projects","resources","whatsapp"]) {
      expect((await call("maestro/"+path+"?deny")).status).toBe(403);
      expect((await call("maestro/"+path)).status).toBe(200);
    }
    expect((await call("bots")).status).toBe(404);
    expect((await call("maestro/chat")).status).toBe(404);
    expect(await (await call("maestro/resources")).json()).toMatchObject({bots:expect.arrayContaining([expect.objectContaining({id:"stable"})])});
    expect(readFileSync(file,"utf8")).toBe(saved);
  } finally {server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true});}
});
