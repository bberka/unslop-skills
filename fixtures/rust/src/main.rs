use std::env;
use std::process;

fn main() {
    let dsn = match env::var("DATABASE_URL") {
        Ok(dsn) => dsn,
        Err(_missing) => {
            eprintln!("DATABASE_URL is not set");
            process::exit(2);
        }
    };
    println!("connecting to {dsn}");
}
