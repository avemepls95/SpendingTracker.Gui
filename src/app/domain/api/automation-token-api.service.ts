import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AutomationTokenInfoDto, CreatedAutomationTokenDto } from '../dto/api.dto';

/** Токен, по которому команды iPhone записывают доходы из уведомлений банка. */
@Injectable({ providedIn: 'root' })
export class AutomationTokenApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.spendingApi}v1/automation-token`;

  /** День создания токена (dd.MM.yyyy) или null, если токена нет. */
  getTokenInfo(): Observable<{ createdDate: string | null }> {
    return this.http
      .get<AutomationTokenInfoDto | null>(this.baseUrl)
      .pipe(map((dto) => ({ createdDate: dto?.createdDate ?? null })));
  }

  /** Новый токен взамен прежнего. Открытый токен сервер отдаёт только здесь. */
  createToken(): Observable<string> {
    return this.http
      .post<CreatedAutomationTokenDto>(`${this.baseUrl}/create`, {})
      .pipe(map((dto) => dto.token));
  }

  revokeToken(): Observable<unknown> {
    return this.http.post(`${this.baseUrl}/revoke`, {});
  }
}
