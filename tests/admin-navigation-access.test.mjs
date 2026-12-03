import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const app=readFileSync("apps/flame-chick-admin/app.js","utf8");
const html=readFileSync("apps/flame-chick-admin/index.html","utf8");
const primary=readFileSync("apps/flame-chick-admin/primary-catalog-admin.js","utf8");
test("Admin navigation exposes only Dashboard, Menu, Delivery Areas and Staff",()=>{
 const start=html.indexOf('<nav class="side-nav"'),end=html.indexOf("</nav>",start);
 assert.ok(start>=0&&end>start);
 const nav=html.slice(start,end);
 for(const page of ["dashboard","menu","delivery","staff"])assert.ok(nav.includes('data-page="'+page+'"'),page);
 for(const page of ["orders","categories","deals","modifiers","catalog-v3","media","settings"])assert.ok(!nav.includes('data-page="'+page+'"'),page);
 for(const id of ["page-catalog-v3","page-orders","page-settings"])assert.ok(!html.includes('id="'+id+'"'),id);
});
test("Products, Categories, Deals and Extras are internal Menu sections",()=>{
 assert.ok(html.includes('id="primaryCatalogRoot"'));
 assert.ok(primary.includes("fcv3-section-tabs")&&primary.includes("section-switch"));
 for(const section of ["products","categories","deals","modifiers"])assert.ok(primary.includes("'" + section + "'"));
 assert.ok(app.includes('if(p==="menu")openMenuEditor()'));
 assert.ok(!html.includes("Catalog V3 draft"));
 assert.ok(!html.includes('src="catalog-v3-admin.js"'));
 assert.ok(!html.includes('src="catalog-v3-importer.js"'));
});
test("Only verified Admin and Owner accounts can enter the Admin workspace",()=>{
 const start=app.indexOf("async function bootstrap()"),end=app.indexOf("\nasync function staffApi",start),code=app.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.ok(code.includes('!["admin","owner"].includes(context.actor_role)'));
 assert.ok(code.includes('const allowed=["dashboard","staff","delivery","menu"].includes(button.dataset.page)'));
 assert.ok(code.includes('nav("dashboard")'));
});
test("Dashboard and Delivery Areas keep their protected API paths",()=>{
 const start=app.indexOf("async function loadDashboard()"),end=app.indexOf("\nfunction percentChange",start);
 assert.ok(start>=0&&end>start);
 assert.ok(app.slice(start,end).includes('staffApi("POST",null,{action:"dashboard_summary",payload:body})'));
 assert.ok(app.includes('db("rpc/flame_chick_delivery_configuration_command"'));
 assert.ok(app.includes('deliveryConfigCommand("area_upsert",payload)'));
 assert.ok(app.includes('deliveryConfigCommand("default_fee_set"'));
});
test("Legacy direct catalog CRUD and website media/settings editors are removed",()=>{
 for(const fn of ["editProduct(","editCategory(","editSubcategory(","editDeal(","replaceImage(","rollbackImage(","renderSiteMedia(","saveSettings("])assert.ok(!app.includes(fn),fn);
 for(const table of ["products?","categories?","deals?","restaurant_settings?"])assert.ok(!app.includes('db("'+table),table);
 assert.ok(app.includes('db("rpc/flame_chick_delivery_configuration_command"'));
});
test("Shared dialog remains available for Delivery Area editing",()=>{
 assert.ok(app.includes('function openEditor(title,eyebrow,html,save,refreshAfterSave=()=>{})'));
 const start=app.indexOf("function editArea(id)"),end=app.indexOf("\nfunction wire()",start),area=app.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.ok(area.includes('deliveryConfigCommand("area_upsert",payload)'));
 assert.ok(area.includes('},loadDeliveryConfig);'));
});
