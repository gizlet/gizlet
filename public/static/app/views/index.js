// Every view by name: the Worker renders them all; the browser imports one at a time (router.js).
import * as account from "./account.js";
import * as blog from "./blog.js";
import * as blogMap from "./blog-map.js";
import * as blogSection from "./blog-section.js";
import * as card from "./card.js";
import * as cloud from "./cloud.js";
import * as controllers from "./controllers.js";
import * as create from "./create.js";
import * as developer from "./developer.js";
import * as device from "./device.js";
import * as dmca from "./dmca.js";
import * as explore from "./explore.js";
import * as gizlet from "./gizlet.js";
import * as gizletManage from "./gizlet-manage.js";
import * as handheld from "./handheld.js";
import * as home from "./home.js";
import * as install from "./install.js";
import * as lan from "./lan.js";
import * as leaderboard from "./leaderboard.js";
import * as login from "./login.js";
import * as message from "./message.js";
import * as post from "./post.js";
import * as qualityReport from "./quality-report.js";
import * as resetPassword from "./reset-password.js";
import * as shell from "./shell.js";
import * as shop from "./shop.js";

export const VIEWS = { account, blog, "blog-map": blogMap, "blog-section": blogSection, card, cloud, controllers, create, developer, device, dmca, explore, gizlet, "gizlet-manage": gizletManage, handheld, home, install, lan, leaderboard, login, message, post, "quality-report": qualityReport, "reset-password": resetPassword, shell, shop };
