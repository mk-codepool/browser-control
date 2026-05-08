import 'zone.js';
import { ApplicationRef } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { from, Observable } from 'rxjs';
import { AppComponent } from './app/app.component';
import { appConfig } from './app/app.config';

const application$: Observable<ApplicationRef> = from(bootstrapApplication(AppComponent, appConfig));

application$.subscribe({
  error: (error: Error): void => {
    console.error(error.message);
  }
});
