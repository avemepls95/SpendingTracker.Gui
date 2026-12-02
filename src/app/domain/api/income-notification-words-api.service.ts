import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { environment } from '../../../environments/environment';
import { IncomeNotificationWordsDto } from '../dto/api.dto';

export interface IncomeNotificationWords {
  readonly stopWords: readonly string[];
  readonly balanceWords: readonly string[];
}

/** Слова, по которым сервис отличает зачисление от остальных уведомлений банка. */
@Injectable({ providedIn: 'root' })
export class IncomeNotificationWordsApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.spendingApi}v1/income-notification-words`;

  getWords(): Observable<IncomeNotificationWords> {
    return this.http.get<IncomeNotificationWordsDto>(this.baseUrl).pipe(
      map((dto) => ({
        stopWords: dto.stopWords ?? [],
        balanceWords: dto.balanceWords ?? [],
      })),
    );
  }

  updateWords(words: IncomeNotificationWords): Observable<unknown> {
    return this.http.post(`${this.baseUrl}/update`, words);
  }

  /** Возвращает исходные списки. */
  resetWords(): Observable<unknown> {
    return this.http.post(`${this.baseUrl}/reset`, {});
  }
}
