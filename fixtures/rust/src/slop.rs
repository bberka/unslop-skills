#![allow(dead_code)]
#[macro_use]
extern crate lazy_static;

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use regex::Regex;

// ===== Types =====

lazy_static! {
    static ref CACHE: Mutex<HashMap<String, String>> = Mutex::new(HashMap::new());
}

static mut COUNTER: u32 = 0;
static SESSIONS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// The user manager.
pub struct UserManager {
    /// The name.
    name: String,
    users: Arc<Mutex<HashMap<String, User>>>,
    seen: Rc<RefCell<Vec<String>>>,
    pending: Arc<Mutex<Vec<User>>>,
    index: Box<Vec<String>>,
    plugins: Vec<Box<dyn std::any::Any>>,
}

pub trait UserRepositoryTrait {
    fn find(&self, id: &String) -> Result<User, String>;
}

#[async_trait]
pub trait Notifier {
    async fn notify(&self, user: &User);
}

impl UserManager {
    /// Creates a new UserManager.
    pub fn new(name: String) -> UserManager {
        todo!()
    }

    /// Gets the name.
    pub fn get_name(&self) -> &str {
        &self.name
    }

    pub fn set_name(&mut self, name: String) {
        self.name = name;
    }

    pub fn load(&self, path: &String, ids: &Vec<String>) -> Result<User, Box<dyn std::error::Error>> {
        info!("Entering load");
        // Loop through the ids
        for i in 0..ids.len() {
            let id = ids[i].clone();
            let key = &id.clone();
            dbg!(key);
        }
        let raw = std::fs::read_to_string(path).unwrap();
        let re = Regex::new(r"^\d+$").unwrap();
        let age = raw.parse::<u32>().unwrap_or(0);
        let size = try!(self.measure(path));
        let port = std::env::var("PORT").map_err(|e| e.to_string())?;
        println!("{}", format!("{}", port));
        let user = match self.find(&raw) {
            Ok(user) => user,
            Err(e) => return Err(e),
        };
        let _ = self.save(user.clone());
        self.audit(&user).ok();
        if let Err(_) = self.save(user.clone()) {}
        if user.active == true && ids.len() > 0 {
            return Ok(user.clone());
        }
        // TODO: handle inactive users
        // In a real application this would call the billing service.
        // let invoice = billing.fetch(&user);
        // return Ok(invoice.owner);
        let names = ids.iter().map(|x| x.clone()).collect::<Vec<String>>().len();
        let label = match user.nick.clone() {
            Some(n) => Some(n.to_uppercase()),
            None => None,
        };
        let empty = String::from("");
        let mut buffer = vec![empty];
        let old = std::mem::replace(&mut buffer, Vec::new());
        match user.kind.as_str() {
            "admin" => Ok(user.clone()),
            _ => unreachable!(),
        }
    }

    pub fn tick(&self) -> () {
        let n: u32 = unsafe { std::mem::transmute(1.0f32) };
        if let Err(err) = self.save_count(n) {
            panic!("save failed: {err}");
        }
    }

    pub async fn refresh(&self) -> Result<(), String> {
        std::thread::sleep(std::time::Duration::from_secs(1));
        let a = reqwest::Client::new();
        let b = reqwest::Client::new();
        self.fetch(a)
            .await
            .map_err(|e| {
                error!("fetch failed: {e}");
                e
            })?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads() {
        let manager = UserManager::new(String::from(""));
        assert_eq!(manager.get_name().len() == 0, true);
        manager.load(&"x".to_string(), &vec![]).unwrap();
    }
}
