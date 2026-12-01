import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { environment } from '../../../environments/environment';
import { formatApiDate } from '../../shared/util/date.util';
import { IncomeDto } from '../dto/api.dto';
import { toIncome } from '../mappers/mappers';
import { Income } from '../models/models';

/** Обращения к API доходов. */
@Injectable({ providedIn: 'root' })
export class IncomeApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.spendingApi}v1/income`;

  /** Страница доходов, свежие первыми. */
  getIncomes(offset: number, count: number): Observable<readonly Income[]> {
    const params = new HttpParams().set('offset', offset).set('count', count);

    return this.http
      .get<readonly IncomeDto[] | null>(`${this.baseUrl}/list`, { params })
      .pipe(map((items) => (items ?? []).map(toIncome)));
  }

  updateIncome(income: {
    id: number;
    amount: number;
    currencyId: string;
    date: Date;
    description: string;
  }): Observable<unknown> {
    return this.http.post(`${this.baseUrl}/update`, {
      id: income.id,
      amount: income.amount,
      currencyId: income.currencyId,
      date: formatApiDate(income.date),
      description: income.description,
    });
  }

  deleteIncome(id: number): Observable<unknown> {
    return this.http.post(`${this.baseUrl}/delete`, { id });
  }
}
