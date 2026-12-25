import { registerRootComponent } from "expo";
import { startDriveBackups } from "@/services/googleDrive/background";
import { deleteLeftoverMedia } from "@/services/media";
import App from "./App";

// registerRootComponent calls AppRegistry.registerComponent('main', () => App)
// and installs the native runtime setup expected by Expo modules.
registerRootComponent(App);
deleteLeftoverMedia();
startDriveBackups();
