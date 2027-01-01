from pathlib import Path
from urllib.parse import quote_plus
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = PROJECT_ROOT / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # MySQL 8.0
    mysql_host: str = "127.0.0.1"
    mysql_port: int = 3306
    mysql_user: str = "root"
    mysql_password: str = ""
    mysql_database: str = "deep_research_wiki"
    database_url: str = ""

    # Dify Service API
    dify_base_url: str = "http://localhost/v1"
    dify_api_key: str = ""

    # OpenAI 兼容大模型（用于 Wiki Compile 与 Lint）
    llm_base_url: str = "https://api.xiaomimimo.com/v1"
    llm_api_key: str = ""
    llm_model: str = "mimo-v2.6-flash"

    # Milvus 向量数据库 + 本机 Ollama Embedding
    milvus_uri: str = "http://127.0.0.1:19530"
    ollama_base_url: str = "http://127.0.0.1:11434"
    embedding_model: str = "mofanke/acge_text_embedding:latest"
    embedding_dim: int = 1024

    # 本地 Git/Markdown Vault
    vault_dir: str = str(PROJECT_ROOT / "vault")
    backend_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    def resolved_database_url(self) -> str:
        if self.database_url.strip():
            return self.database_url.strip()
        user = quote_plus(self.mysql_user)
        pwd = quote_plus(self.mysql_password)
        return (
            f"mysql+pymysql://{user}:{pwd}@{self.mysql_host}:{self.mysql_port}"
            f"/{self.mysql_database}?charset=utf8mb4"
        )

    def resolved_server_url_without_db(self) -> str:
        user = quote_plus(self.mysql_user)
        pwd = quote_plus(self.mysql_password)
        return f"mysql+pymysql://{user}:{pwd}@{self.mysql_host}:{self.mysql_port}/?charset=utf8mb4"

    def is_dify_configured(self) -> bool:
        key = (self.dify_api_key or "").strip()
        return bool(key) and not key.startswith("请填写")

    def is_llm_configured(self) -> bool:
        key = (self.llm_api_key or "").strip()
        return bool(key) and not key.startswith("请填写")

    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
