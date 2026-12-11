# @pawge/angular

Official Angular adapter for [`@pawge/pawge`](https://www.npmjs.com/package/@pawge/pawge).

## Install

```bash
npm install @pawge/pawge @pawge/angular
```

## Usage

```ts
import { Component } from '@angular/core';
import { PawgePetComponent } from '@pawge/angular';
import bookmark from '@pawge/pawge/pets/bookmark';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [PawgePetComponent],
  template: `<pawge-pet [pet]="pet" spawn="bottom-right" />`,
})
export class AppComponent {
  pet = bookmark;
}
```

SSR safe (uses `PLATFORM_ID` + DOM checks so server rendering never touches browser globals).

## License

FSL-1.1-ALv2 — see [LICENSE](./LICENSE).
