import { CurrencyType } from '@zhajinhua/game-core';

/**
 * Extension interfaces for IAA (Rewarded Video Ads), IAP (In-App Purchases),
 * and future Currency Exchange (region-gated).
 * Currently wired with safe mock/disabled providers for free private-beta play.
 */
export interface AdVerificationResult {
  verified: boolean;
  rewardCurrency: CurrencyType;
  rewardAmount: number;
  provider: string;
}

export interface IAdProvider {
  readonly name: string;
  readonly enabled: boolean;
  verifyRewardedAd(userId: string, placementId: string, token: string): Promise<AdVerificationResult>;
}

export class MockAdProvider implements IAdProvider {
  public readonly name = 'mock_iaa';
  public readonly enabled = false;

  public async verifyRewardedAd(
    _userId: string,
    _placementId: string,
    _token: string,
  ): Promise<AdVerificationResult> {
    return {
      verified: false,
      rewardCurrency: 'chips',
      rewardAmount: 500,
      provider: this.name,
    };
  }
}

export interface IapVerificationResult {
  verified: boolean;
  productId: string;
  grantCurrency: CurrencyType;
  grantAmount: number;
  provider: string;
}

export interface IPaymentProvider {
  readonly name: string;
  readonly enabled: boolean;
  verifyReceipt(userId: string, productId: string, receipt: string): Promise<IapVerificationResult>;
}

export class MockPaymentProvider implements IPaymentProvider {
  public readonly name = 'mock_iap';
  public readonly enabled = false;

  public async verifyReceipt(
    _userId: string,
    productId: string,
    _receipt: string,
  ): Promise<IapVerificationResult> {
    return {
      verified: false,
      productId,
      grantCurrency: 'gems',
      grantAmount: 0,
      provider: this.name,
    };
  }
}

export interface IExchangeAdapter {
  readonly enabled: boolean;
  requestExchange(userId: string, creditsAmount: number): Promise<{ accepted: boolean; reason: string }>;
}

export class DisabledExchangeAdapter implements IExchangeAdapter {
  public readonly enabled = false;

  public async requestExchange(): Promise<{ accepted: boolean; reason: string }> {
    return {
      accepted: false,
      reason: '当前为纯虚拟娱乐版本，暂未开启兑换功能',
    };
  }
}

export class MonetizationGateway {
  constructor(
    public readonly adProvider: IAdProvider = new MockAdProvider(),
    public readonly paymentProvider: IPaymentProvider = new MockPaymentProvider(),
    public readonly exchangeAdapter: IExchangeAdapter = new DisabledExchangeAdapter(),
  ) {}

  public getCapabilities() {
    return {
      iaaEnabled: this.adProvider.enabled,
      iaaProvider: this.adProvider.name,
      iapEnabled: this.paymentProvider.enabled,
      iapProvider: this.paymentProvider.name,
      exchangeEnabled: this.exchangeAdapter.enabled,
    };
  }
}
