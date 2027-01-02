import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { JsonViewerComponent } from './components/json-viewer/json-viewer.component';

@NgModule({
  declarations: [JsonViewerComponent],
  imports: [CommonModule],
  exports: [JsonViewerComponent]
})
export class JsonViewerModule {}
