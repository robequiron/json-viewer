import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { JsonViewerModule } from '@robequiron/json-viewer';
import { AppComponent } from './app.component';

@NgModule({
  declarations: [AppComponent],
  imports: [BrowserModule, JsonViewerModule],
  bootstrap: [AppComponent],
})
export class AppModule {}
