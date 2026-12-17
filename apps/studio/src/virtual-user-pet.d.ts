/** `pawge studio` 注入的作者宠物（vite.config.mjs 的 pawgeUserPet 插件）；在仓库内直接运行 Studio 时为 null */
declare module 'virtual:pawge-studio/user-pet' {
  import type { PetModule } from '@pawge/contracts';
  export const createUserPet: (() => PetModule) | null;
  /** 作者宠物的入口文件（相对作者仓库），只用于界面显示 */
  export const userPetSource: string | null;
}
