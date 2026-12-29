import { Router, type Request, type Response, type NextFunction } from "express";
import { requirePermission } from "../auth/middleware.js";
import { DOCX_TEMPLATE_KINDS } from "../../shared/docxTemplateTypes.js";
import { DocxVersionError, templateKind, listTemplateVersions, uploadTemplateVersion, updateTemplateVersion, downloadTemplateVersion, templateUsage } from "../templates/docxVersionService.js";
export const docxVersionRoutes = Router();
docxVersionRoutes.use(requirePermission("settings.templates"));
const wrap = (fn:(req:Request,res:Response)=>Promise<void>) => (req:Request,res:Response,next:NextFunction) => {fn(req,res).catch(error=>{
  if(error instanceof DocxVersionError) res.status(error.status).json({ok:false,message:error.message}); else next(error);
});};
function id(req:Request){const n=Number(req.params.id);if(!Number.isSafeInteger(n)||n<=0)throw new DocxVersionError(400,"Invalid version ID.");return n;}
docxVersionRoutes.get("/info",wrap(async(_req,res)=>{
  const result: Record<string,unknown>={};
  for(const kind of DOCX_TEMPLATE_KINDS){
    const versions=await listTemplateVersions(kind),custom=versions.filter(v=>v.version>0&&!v.deletedAt),latest=custom[0]||versions.find(v=>v.version===0)!;
    result[kind]={isCustom:custom.length>0,exists:true,sizeBytes:latest.sizeBytes,updatedAt:latest.uploadedAt};
  }
  res.json(result);
}));
docxVersionRoutes.get("/:type/versions",wrap(async(req,res)=>{res.json({rows:await listTemplateVersions(templateKind(req.params.type))});}));
docxVersionRoutes.get("/:type/versions/:id/usage",wrap(async(req,res)=>{res.json({rows:await templateUsage(templateKind(req.params.type),id(req))});}));
docxVersionRoutes.get("/:type/versions/:id/download",wrap(async(req,res)=>{
  const file=await downloadTemplateVersion(templateKind(req.params.type),id(req));
  res.attachment(file.filename).send(file.content);
}));
docxVersionRoutes.get("/:type/download",wrap(async(req,res)=>{
  const file=await downloadTemplateVersion(templateKind(req.params.type));res.attachment(file.filename).send(file.content);
}));
docxVersionRoutes.post("/:type/upload",wrap(async(req,res)=>{
  const result=await uploadTemplateVersion(templateKind(req.params.type),req.body||{},req.authUser?.username||"system");res.json({ok:true,...result,message:"New template version saved. Existing document versions are unchanged."});
}));
docxVersionRoutes.patch("/:type/versions/:id",wrap(async(req,res)=>{
  await updateTemplateVersion(templateKind(req.params.type),id(req),req.body||{},req.authUser?.username||"system");res.json({ok:true});
}));
docxVersionRoutes.delete("/:type/versions/:id",wrap(async(req,res)=>{
  await updateTemplateVersion(templateKind(req.params.type),id(req),req.body||{},req.authUser?.username||"system",true);res.json({ok:true});
}));
// Reset must never destroy retained versions or bypass explicit per-version management.
docxVersionRoutes.post("/:type/reset",wrap(async(_req,res)=>{res.status(409).json({ok:false,message:"Use Manage Versions to disable or delete individual versions. Saved document versions are retained."});}));
