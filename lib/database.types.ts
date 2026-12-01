export type Json =
	| string
	| number
	| boolean
	| null
	| { [key: string]: Json | undefined }
	| Json[];

export type Database = {
	public: {
		Tables: {
			checkout_recovery_email_limits: {
				Row: {
					email_hash: string;
					request_count: number;
					window_started_at: string;
				};
				ComputedFields: never;
				Insert: {
					email_hash: string;
					request_count: number;
					window_started_at?: string;
				};
				Update: {
					email_hash?: string;
					request_count?: number;
					window_started_at?: string;
				};
				Relationships: [];
			};
			checkout_recovery_grants: {
				Row: {
					browser_hash: string;
					expires_at: string;
					order_id: string;
				};
				ComputedFields: never;
				Insert: {
					browser_hash: string;
					expires_at: string;
					order_id: string;
				};
				Update: {
					browser_hash?: string;
					expires_at?: string;
					order_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "checkout_recovery_grants_order_id_fkey";
						columns: ["order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
				];
			};
			checkout_recovery_links: {
				Row: {
					consumed_at: string | null;
					created_at: string;
					expires_at: string;
					order_id: string;
					recipient_hash: string;
					token_hash: string;
				};
				ComputedFields: never;
				Insert: {
					consumed_at?: string | null;
					created_at?: string;
					expires_at?: string;
					order_id: string;
					recipient_hash: string;
					token_hash: string;
				};
				Update: {
					consumed_at?: string | null;
					created_at?: string;
					expires_at?: string;
					order_id?: string;
					recipient_hash?: string;
					token_hash?: string;
				};
				Relationships: [
					{
						foreignKeyName: "checkout_recovery_links_order_id_fkey";
						columns: ["order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
				];
			};
			order_items: {
				Row: {
					created_at: string;
					id: string;
					order_id: string;
					product_id: string;
					product_name: string;
					quantity: number;
					unit_price_cents: number;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: string;
					order_id: string;
					product_id: string;
					product_name: string;
					quantity: number;
					unit_price_cents: number;
				};
				Update: {
					created_at?: string;
					id?: string;
					order_id?: string;
					product_id?: string;
					product_name?: string;
					quantity?: number;
					unit_price_cents?: number;
				};
				Relationships: [
					{
						foreignKeyName: "order_items_order_id_fkey";
						columns: ["order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "order_items_product_id_fkey";
						columns: ["product_id"];
						isOneToOne: false;
						referencedRelation: "products";
						referencedColumns: ["id"];
					},
				];
			};
			order_notification_outbox: {
				Row: {
					attempts: number;
					claim_token: string | null;
					claim_until: string | null;
					created_at: string;
					first_send_at: string | null;
					id: string;
					kind: string;
					last_error: string | null;
					next_attempt_at: string;
					order_id: string;
					payload: Json | null;
					provider_id: string | null;
					sent_at: string | null;
					snapshot: Json | null;
					status: string;
				};
				ComputedFields: never;
				Insert: {
					attempts?: number;
					claim_token?: string | null;
					claim_until?: string | null;
					created_at?: string;
					first_send_at?: string | null;
					id?: string;
					kind: string;
					last_error?: string | null;
					next_attempt_at?: string;
					order_id: string;
					payload?: Json | null;
					provider_id?: string | null;
					sent_at?: string | null;
					snapshot?: Json | null;
					status?: string;
				};
				Update: {
					attempts?: number;
					claim_token?: string | null;
					claim_until?: string | null;
					created_at?: string;
					first_send_at?: string | null;
					id?: string;
					kind?: string;
					last_error?: string | null;
					next_attempt_at?: string;
					order_id?: string;
					payload?: Json | null;
					provider_id?: string | null;
					sent_at?: string | null;
					snapshot?: Json | null;
					status?: string;
				};
				Relationships: [
					{
						foreignKeyName: "order_notification_outbox_order_id_fkey";
						columns: ["order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
				];
			};
			orders: {
				Row: {
					access_token_hash: string;
					checkout_attempt_id: string | null;
					checkout_request_hash: string | null;
					confirmation_email_sent_at: string | null;
					created_at: string;
					currency: string;
					customer_email: string | null;
					dedication: string | null;
					discount_cents: number;
					discount_code: string | null;
					id: string;
					paid_at: string | null;
					reconciliation_after: string;
					reconciliation_claim_token: string | null;
					reconciliation_claim_until: string | null;
					reconciliation_issue: string | null;
					shipping_address_line1: string | null;
					shipping_address_line2: string | null;
					shipping_cents: number;
					shipping_city: string | null;
					shipping_country_code: string | null;
					shipping_name: string | null;
					shipping_phone: string | null;
					shipping_postal_code: string | null;
					shipping_region: string | null;
					status: string;
					stripe_checkout_session_id: string | null;
					stripe_payment_intent_id: string | null;
					stripe_session_expires_at: string | null;
					subtotal_cents: number;
					total_cents: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					access_token_hash: string;
					checkout_attempt_id?: string | null;
					checkout_request_hash?: string | null;
					confirmation_email_sent_at?: string | null;
					created_at?: string;
					currency?: string;
					customer_email?: string | null;
					dedication?: string | null;
					discount_cents?: number;
					discount_code?: string | null;
					id?: string;
					paid_at?: string | null;
					reconciliation_after?: string;
					reconciliation_claim_token?: string | null;
					reconciliation_claim_until?: string | null;
					reconciliation_issue?: string | null;
					shipping_address_line1?: string | null;
					shipping_address_line2?: string | null;
					shipping_cents?: number;
					shipping_city?: string | null;
					shipping_country_code?: string | null;
					shipping_name?: string | null;
					shipping_phone?: string | null;
					shipping_postal_code?: string | null;
					shipping_region?: string | null;
					status?: string;
					stripe_checkout_session_id?: string | null;
					stripe_payment_intent_id?: string | null;
					stripe_session_expires_at?: string | null;
					subtotal_cents: number;
					total_cents: number;
					updated_at?: string;
				};
				Update: {
					access_token_hash?: string;
					checkout_attempt_id?: string | null;
					checkout_request_hash?: string | null;
					confirmation_email_sent_at?: string | null;
					created_at?: string;
					currency?: string;
					customer_email?: string | null;
					dedication?: string | null;
					discount_cents?: number;
					discount_code?: string | null;
					id?: string;
					paid_at?: string | null;
					reconciliation_after?: string;
					reconciliation_claim_token?: string | null;
					reconciliation_claim_until?: string | null;
					reconciliation_issue?: string | null;
					shipping_address_line1?: string | null;
					shipping_address_line2?: string | null;
					shipping_cents?: number;
					shipping_city?: string | null;
					shipping_country_code?: string | null;
					shipping_name?: string | null;
					shipping_phone?: string | null;
					shipping_postal_code?: string | null;
					shipping_region?: string | null;
					status?: string;
					stripe_checkout_session_id?: string | null;
					stripe_payment_intent_id?: string | null;
					stripe_session_expires_at?: string | null;
					subtotal_cents?: number;
					total_cents?: number;
					updated_at?: string;
				};
				Relationships: [];
			};
			products: {
				Row: {
					active: boolean;
					contents: string[];
					created_at: string;
					description: string;
					features: string[];
					id: string;
					image_paths: string[];
					name: string;
					price_cents: number;
					short_description: string;
					slug: string;
					specs: NonNullable<Json>;
					stock: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					active?: boolean;
					contents?: string[];
					created_at?: string;
					description: string;
					features?: string[];
					id?: string;
					image_paths?: string[];
					name: string;
					price_cents: number;
					short_description: string;
					slug: string;
					specs?: NonNullable<Json>;
					stock?: number;
					updated_at?: string;
				};
				Update: {
					active?: boolean;
					contents?: string[];
					created_at?: string;
					description?: string;
					features?: string[];
					id?: string;
					image_paths?: string[];
					name?: string;
					price_cents?: number;
					short_description?: string;
					slug?: string;
					specs?: NonNullable<Json>;
					stock?: number;
					updated_at?: string;
				};
				Relationships: [];
			};
			stock_reservations: {
				Row: {
					created_at: string;
					expires_at: string;
					id: string;
					order_id: string;
					product_id: string;
					quantity: number;
					status: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					expires_at: string;
					id?: string;
					order_id: string;
					product_id: string;
					quantity: number;
					status?: string;
				};
				Update: {
					created_at?: string;
					expires_at?: string;
					id?: string;
					order_id?: string;
					product_id?: string;
					quantity?: number;
					status?: string;
				};
				Relationships: [
					{
						foreignKeyName: "stock_reservations_order_id_fkey";
						columns: ["order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "stock_reservations_product_id_fkey";
						columns: ["product_id"];
						isOneToOne: false;
						referencedRelation: "products";
						referencedColumns: ["id"];
					},
				];
			};
			stripe_events: {
				Row: {
					attempts: number;
					id: string;
					processed_at: string | null;
					processing_error: string | null;
					received_at: string;
					type: string;
				};
				ComputedFields: never;
				Insert: {
					attempts?: number;
					id: string;
					processed_at?: string | null;
					processing_error?: string | null;
					received_at?: string;
					type: string;
				};
				Update: {
					attempts?: number;
					id?: string;
					processed_at?: string | null;
					processing_error?: string | null;
					received_at?: string;
					type?: string;
				};
				Relationships: [];
			};
			waitlist: {
				Row: {
					commercial_communications_accepted_at: string | null;
					confirmation_email_attempts: number;
					confirmation_email_claim_token: string | null;
					confirmation_email_locked_until: string | null;
					confirmation_email_next_retry_at: string;
					confirmation_email_sent_at: string | null;
					confirmation_email_status: string;
					discount_code: string | null;
					discount_code_expires_at: string | null;
					discount_code_reserved_order_id: string | null;
					discount_code_reserved_until: string | null;
					discount_code_used_at: string | null;
					discount_code_used_order_id: string | null;
					id: number;
					privacy_accepted_at: string;
					user_email: string;
					user_last_name: string;
					user_name: string;
				};
				ComputedFields: never;
				Insert: {
					commercial_communications_accepted_at?: string | null;
					confirmation_email_attempts?: number;
					confirmation_email_claim_token?: string | null;
					confirmation_email_locked_until?: string | null;
					confirmation_email_next_retry_at?: string;
					confirmation_email_sent_at?: string | null;
					confirmation_email_status?: string;
					discount_code?: string | null;
					discount_code_expires_at?: string | null;
					discount_code_reserved_order_id?: string | null;
					discount_code_reserved_until?: string | null;
					discount_code_used_at?: string | null;
					discount_code_used_order_id?: string | null;
					id?: number;
					privacy_accepted_at: string;
					user_email: string;
					user_last_name: string;
					user_name: string;
				};
				Update: {
					commercial_communications_accepted_at?: string | null;
					confirmation_email_attempts?: number;
					confirmation_email_claim_token?: string | null;
					confirmation_email_locked_until?: string | null;
					confirmation_email_next_retry_at?: string;
					confirmation_email_sent_at?: string | null;
					confirmation_email_status?: string;
					discount_code?: string | null;
					discount_code_expires_at?: string | null;
					discount_code_reserved_order_id?: string | null;
					discount_code_reserved_until?: string | null;
					discount_code_used_at?: string | null;
					discount_code_used_order_id?: string | null;
					id?: number;
					privacy_accepted_at?: string;
					user_email?: string;
					user_last_name?: string;
					user_name?: string;
				};
				Relationships: [
					{
						foreignKeyName: "waitlist_discount_reserved_order_fkey";
						columns: ["discount_code_reserved_order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "waitlist_discount_used_order_fkey";
						columns: ["discount_code_used_order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
				];
			};
		};
		Views: {
			[_ in never]: never;
		};
		Functions: {
			apply_verified_stripe_checkout: {
				Args: {
					p_action: string;
					p_amount_total: number;
					p_currency: string;
					p_order_id: string;
					p_payment_intent_id?: string;
					p_session_id: string;
				};
				Returns: string;
			};
			attach_checkout_session: {
				Args: {
					p_expires_at: string;
					p_order_id: string;
					p_session_id: string;
				};
				Returns: undefined;
			};
			claim_checkout_reconciliation: {
				Args: { p_limit?: number; p_token: string };
				Returns: {
					order_id: string;
					session_id: string;
				}[];
			};
			claim_checkout_recovery_email: {
				Args: { p_email_hash: string };
				Returns: boolean;
			};
			claim_order_notifications: {
				Args: { p_limit?: number; p_token: string };
				Returns: {
					kind: string;
					notification_id: string;
					payload: Json;
					snapshot: Json;
					status: string;
				}[];
			};
			claim_waitlist_email: { Args: { p_email?: string }; Returns: Json };
			cleanup_checkout_recovery: { Args: { p_limit?: number }; Returns: Json };
			consume_reservation: { Args: { p_order_id: string }; Returns: string };
			create_checkout_order: {
				Args: {
					p_access_token_hash: string;
					p_discount_code?: string;
					p_product_id: string;
					p_quantity: number;
					p_shipping_cents: number;
				};
				Returns: Json;
			};
			create_idempotent_checkout_order:
				| {
						Args: {
							p_access_token_hash: string;
							p_checkout_attempt_id: string;
							p_checkout_request_hash: string;
							p_customer: Json;
							p_dedication?: string;
							p_discount_code?: string;
							p_product_id: string;
							p_quantity: number;
							p_shipping_address: Json;
							p_shipping_cents: number;
						};
						Returns: Json;
				  }
				| {
						Args: {
							p_access_token_hash: string;
							p_checkout_attempt_id: string;
							p_checkout_request_hash: string;
							p_discount_code?: string;
							p_product_id: string;
							p_quantity: number;
							p_shipping_cents: number;
						};
						Returns: Json;
				  };
			find_checkout_recovery_orders: {
				Args: { p_email: string };
				Returns: {
					attempt_id: string;
					created_at: string;
					order_id: string;
				}[];
			};
			finish_checkout_reconciliation: {
				Args: { p_order_id: string; p_outcome: string; p_token: string };
				Returns: boolean;
			};
			finish_order_notification: {
				Args: {
					p_id: string;
					p_outcome: string;
					p_provider_id?: string;
					p_token: string;
				};
				Returns: boolean;
			};
			finish_waitlist_email: {
				Args: { p_email: string; p_success: boolean; p_token: string };
				Returns: boolean;
			};
			get_checkout_recovery_grant: {
				Args: { p_attempt_id: string; p_browser_hash: string };
				Returns: {
					currency: string;
					id: string;
					status: string;
					stripe_checkout_session_id: string;
					total_cents: number;
				}[];
			};
			get_storefront_product: {
				Args: { p_slug: string };
				Returns: {
					active: boolean;
					contents: string[];
					created_at: string;
					description: string;
					features: string[];
					id: string;
					image_paths: string[];
					name: string;
					price_cents: number;
					short_description: string;
					slug: string;
					specs: Json;
					stock: number;
					updated_at: string;
				}[];
			};
			prepare_order_notification: {
				Args: { p_id: string; p_payload: Json; p_token: string };
				Returns: Json;
			};
			process_stripe_checkout_event: {
				Args: {
					p_action: string;
					p_amount_total: number;
					p_currency: string;
					p_event_id: string;
					p_event_type: string;
					p_order_id: string;
					p_payment_intent_id?: string;
					p_session_id: string;
				};
				Returns: string;
			};
			record_stripe_event_failure: {
				Args: { p_event_id: string };
				Returns: undefined;
			};
			redeem_checkout_recovery_link: {
				Args: { p_browser_hash: string; p_token_hash: string };
				Returns: string;
			};
			register_stripe_event_attempt: {
				Args: { p_event_id: string; p_event_type: string };
				Returns: undefined;
			};
			register_waitlist: {
				Args: {
					p_commercial_communications_accepted: boolean;
					p_email: string;
					p_last_name: string;
					p_name: string;
				};
				Returns: Json;
			};
			release_reservation: { Args: { p_order_id: string }; Returns: string };
			reserve_discount_code: {
				Args: { p_code: string; p_order_id: string; p_ttl?: string };
				Returns: number;
			};
			reserve_stock: {
				Args: {
					p_order_id: string;
					p_product_id: string;
					p_quantity: number;
					p_ttl?: string;
				};
				Returns: string;
			};
			start_order_notification_send: {
				Args: { p_id: string; p_token: string };
				Returns: Json;
			};
		};
		Enums: {
			[_ in never]: never;
		};
		CompositeTypes: {
			[_ in never]: never;
		};
	};
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
	keyof Database,
	"public"
>];

export type Tables<
	DefaultSchemaTableNameOrOptions extends
		| keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
		| { schema: keyof DatabaseWithoutInternals },
	TableName extends (DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
				DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
		: never) = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
			DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
			Row: infer R;
		}
		? R
		: never
	: DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
				DefaultSchema["Views"])
		? (DefaultSchema["Tables"] &
				DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
				Row: infer R;
			}
			? R
			: never
		: never;

export type TablesInsert<
	DefaultSchemaTableNameOrOptions extends
		keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
	TableName extends (DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
		: never) = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
			Insert: infer I;
		}
		? I
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
		? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
				Insert: infer I;
			}
			? I
			: never
		: never;

export type TablesUpdate<
	DefaultSchemaTableNameOrOptions extends
		keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
	TableName extends (DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
		: never) = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
			Update: infer U;
		}
		? U
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
		? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
				Update: infer U;
			}
			? U
			: never
		: never;

export type Enums<
	DefaultSchemaEnumNameOrOptions extends
		keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
	EnumName extends (DefaultSchemaEnumNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
		: never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
	: DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
		? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
		: never;

export type CompositeTypes<
	PublicCompositeTypeNameOrOptions extends
		| keyof DefaultSchema["CompositeTypes"]
		| { schema: keyof DatabaseWithoutInternals },
	CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
		: never) = never,
> = PublicCompositeTypeNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
	: PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
		? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
		: never;

export const Constants = {
	public: {
		Enums: {},
	},
} as const;
